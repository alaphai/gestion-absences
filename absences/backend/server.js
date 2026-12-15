import express from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { MongoClient } from 'mongodb'
import { randomUUID, randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const enLigne = process.env.NODE_ENV === 'production'
if (enLigne && (!process.env.JWT_SECRET || !process.env.MONGO_URL)) throw new Error('JWT_SECRET et MONGO_URL sont obligatoires.')
const SECRET = process.env.JWT_SECRET || randomBytes(32).toString('hex')
const client = new MongoClient(process.env.MONGO_URL || 'mongodb://127.0.0.1:27017')
await client.connect()
const db = client.db('gestion_absences')
const users = db.collection('utilisateurs'), etudiants = db.collection('etudiants'), absences = db.collection('absences')
await users.createIndex({ email: 1 }, { unique: true })
const text = v => (typeof v === 'string' ? v.trim() : '')
const app = express()
app.set('trust proxy', 1)
app.use(express.json())
app.use(express.static(fileURLToPath(new URL('../frontend/dist', import.meta.url))))

// 10 essais de connexion par adresse toutes les 15 minutes
const essais = new Map()
setInterval(() => essais.clear(), 15 * 60 * 1000).unref()
const limite = (req, res, next) => {
  const n = (essais.get(req.ip) || 0) + 1
  essais.set(req.ip, n)
  return n > 10 ? res.status(429).json({ erreur: 'Trop d’essais. Réessayez dans 15 minutes.' }) : next()
}

const route = fn => (req, res, next) => fn(req, res, next).catch(e => {
  if (e.code === 11000) return res.status(400).json({ erreur: 'Cet e-mail existe déjà.' })
  console.error(e); res.status(500).json({ erreur: 'Erreur du serveur.' })
})
const non = (res, erreur, code = 400) => res.status(code).json({ erreur })

async function creerCompte(body, role) {
  const nom = text(body.nom), email = text(body.email).toLowerCase(), mdp = text(body.motDePasse)
  if (!nom || !email.includes('@') || mdp.length < 8) return false
  await users.insertOne({ id: randomUUID(), nom, email, role, hash: await bcrypt.hash(mdp, 10) })
  return true
}
const session = u => ({ token: jwt.sign({ id: u.id }, SECRET, { expiresIn: '8h' }), user: { id: u.id, nom: u.nom, role: u.role } })

app.get('/api/etat', route(async (req, res) => res.json({ initialiser: (await users.countDocuments()) === 0 })))
app.post('/api/initialiser', limite, route(async (req, res) => {
  if (await users.countDocuments()) return non(res, 'Administrateur déjà créé.', 403)
  if (!await creerCompte(req.body, 'admin')) return non(res, 'Nom, e-mail et mot de passe (8 caractères) requis.')
  res.json(session(await users.findOne({ email: text(req.body.email).toLowerCase() })))
}))
app.post('/api/connexion', limite, route(async (req, res) => {
  const u = await users.findOne({ email: text(req.body.email).toLowerCase() })
  if (!u || !await bcrypt.compare(text(req.body.motDePasse), u.hash)) return non(res, 'E-mail ou mot de passe incorrect.', 401)
  res.json(session(u))
}))

app.use('/api', route(async (req, res, next) => {
  let id
  try { id = jwt.verify((req.headers.authorization || '').slice(7), SECRET).id } catch { return non(res, 'Reconnectez-vous.', 401) }
  req.user = await users.findOne({ id })
  if (!req.user) return non(res, 'Reconnectez-vous.', 401)
  next()
}))
const admin = (req, res, next) => req.user.role === 'admin' ? next() : non(res, 'Réservé à l’administrateur.', 403)

async function donnees(req, res) {
  const p = { projection: { _id: 0, hash: 0 } }
  res.json({
    etudiants: await etudiants.find({}, p).toArray(),
    absences: await absences.find({}, p).toArray(),
    utilisateurs: req.user.role === 'admin' ? await users.find({}, p).toArray() : [],
  })
}
app.get('/api/data', route(donnees))
app.post('/api/utilisateurs', admin, route(async (req, res) => {
  const role = req.body.role === 'admin' ? 'admin' : 'utilisateur'
  if (!await creerCompte(req.body, role)) return non(res, 'Nom, e-mail et mot de passe (8 caractères) requis.')
  await donnees(req, res)
}))
app.delete('/api/utilisateurs/:id', admin, route(async (req, res) => {
  if (req.params.id === req.user.id) return non(res, 'Impossible de supprimer votre propre compte.')
  await users.deleteOne({ id: req.params.id }); await donnees(req, res)
}))
app.post('/api/etudiants', admin, route(async (req, res) => {
  const nom = text(req.body.nom), classe = text(req.body.classe)
  if (!nom || !classe) return non(res, 'Nom et classe obligatoires.')
  await etudiants.insertOne({ id: randomUUID(), nom, classe }); await donnees(req, res)
}))
app.delete('/api/etudiants/:id', admin, route(async (req, res) => {
  await etudiants.deleteOne({ id: req.params.id })
  await absences.deleteMany({ etudiantId: req.params.id }); await donnees(req, res)
}))
app.post('/api/absences', route(async (req, res) => {
  const etudiantId = text(req.body.etudiantId), date = text(req.body.date), heures = Number(req.body.heures)
  if (!await etudiants.findOne({ id: etudiantId }) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !(heures > 0 && heures <= 12))
    return non(res, 'Choisissez un étudiant, une date et 1 à 12 heures.')
  await absences.insertOne({ id: randomUUID(), etudiantId, date, heures, motif: text(req.body.motif), justifiee: false, saisiePar: req.user.nom })
  await donnees(req, res)
}))
app.patch('/api/absences/:id', admin, route(async (req, res) => {
  const a = await absences.findOne({ id: req.params.id })
  if (!a) return non(res, 'Absence introuvable.', 404)
  await absences.updateOne({ id: a.id }, { $set: { justifiee: !a.justifiee } }); await donnees(req, res)
}))
app.delete('/api/absences/:id', admin, route(async (req, res) => {
  await absences.deleteOne({ id: req.params.id }); await donnees(req, res)
}))

const port = process.env.PORT || 3001
app.listen(port, enLigne ? '0.0.0.0' : '127.0.0.1', () => console.log('MongoDB connecté. Port ' + port))