import { useEffect, useState } from 'react'

const lire = () => JSON.parse(sessionStorage.getItem('session') || 'null')

async function appel(url, method = 'GET', body) {
  const res = await fetch('/api/' + url, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + lire()?.token },
    body: body && JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(json.erreur || 'Le serveur ne répond pas.'), { status: res.status })
  return json
}
const valeurs = form => Object.fromEntries(new FormData(form))
const Alerte = ({ texte }) => texte && <p role="alert" className="rounded-xl bg-rose-100 p-3 text-rose-800">{texte}</p>

function Connexion({ onOk }) {
  const [premier, setPremier] = useState(false)
  const [erreur, setErreur] = useState('')
  useEffect(() => { appel('etat').then(r => setPremier(r.initialiser)).catch(e => setErreur(e.message)) }, [])
  async function envoyer(e) {
    e.preventDefault()
    try { onOk(await appel(premier ? 'initialiser' : 'connexion', 'POST', valeurs(e.target))) }
    catch (err) { setErreur(err.message) }
  }
  return (
    <div className="grid min-h-screen bg-teal-50 md:grid-cols-2">
      <div className="flex flex-col justify-center bg-teal-950 p-10 text-white">
        <h1 className="text-4xl font-extrabold md:text-5xl">Présences claires, classes suivies.</h1>
        <p className="mt-4 text-teal-200">Enregistrez et suivez les absences de vos étudiants.</p>
      </div>
      <form onSubmit={envoyer} className="m-auto w-full max-w-sm space-y-4 p-6">
        <h2 className="text-2xl font-extrabold">{premier ? 'Créer l’administrateur' : 'Se connecter'}</h2>
        <Alerte texte={erreur} />
        {premier && <input name="nom" placeholder="Nom complet" required className="champ" />}
        <input name="email" type="email" placeholder="E-mail" required className="champ" />
        <input name="motDePasse" type="password" placeholder="Mot de passe" minLength={premier ? 8 : 1} required className="champ" />
        <button className="btn w-full">{premier ? 'Créer le compte' : 'Se connecter'}</button>
      </form>
    </div>
  )
}

export default function App() {
  const [session, setSession] = useState(lire)
  const [data, setData] = useState({ etudiants: [], absences: [], utilisateurs: [] })
  const [page, setPage] = useState('Tableau de bord')
  const [erreur, setErreur] = useState('')
  const [filtre, setFiltre] = useState('')

  const connecter = s => { sessionStorage.setItem('session', JSON.stringify(s)); setSession(s) }
  const sortir = () => { sessionStorage.removeItem('session'); setSession(null); setPage('Tableau de bord') }
  async function api(url, method, body) {
    try { setData(await appel(url, method, body)); setErreur(''); return true }
    catch (e) { if (e.status === 401) sortir(); else setErreur(e.message); return false }
  }
  useEffect(() => { if (session) api('data') }, [session])
  if (!session) return <Connexion onOk={connecter} />

  const estAdmin = session.user.role === 'admin'
  const etudiant = id => data.etudiants.find(e => e.id === id)
  const heures = liste => liste.reduce((s, a) => s + a.heures, 0)
  const liste = data.absences
    .filter(a => etudiant(a.etudiantId)?.nom.toLowerCase().includes(filtre.toLowerCase()))
    .sort((a, b) => b.date.localeCompare(a.date))
  const supprimer = (url, quoi) => confirm(`Supprimer ${quoi} ?`) && api(url, 'DELETE')
  async function ajouter(e, url) {
    e.preventDefault()
    const form = e.target
    if (await api(url, 'POST', valeurs(form))) form.reset()
  }
  const pages = ['Tableau de bord', 'Absences', 'Étudiants', ...(estAdmin ? ['Utilisateurs'] : [])]
  const Retirer = ({ url, quoi }) => estAdmin && <button onClick={() => supprimer(url, quoi)} className="font-semibold text-rose-700">Supprimer</button>

  const lignes = items => items.length === 0 ? <p className="carte text-slate-600">Aucune absence pour le moment.</p> : items.map(a => (
    <div key={a.id} className="carte flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="font-semibold">{etudiant(a.etudiantId)?.nom}</p>
        <p className="text-sm text-slate-600">{a.date.split('-').reverse().join('/')}, {a.heures} h. {a.motif}</p>
      </div>
      <div className="flex gap-4">
        <button disabled={!estAdmin} onClick={() => api('absences/' + a.id, 'PATCH')}
          className={'rounded-full px-3 py-1 text-sm font-semibold ' + (a.justifiee ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800')}>
          {a.justifiee ? 'Justifiée' : 'Non justifiée'}
        </button>
        <Retirer url={'absences/' + a.id} quoi="cette absence" />
      </div>
    </div>
  ))

  return (
    <div className="min-h-screen bg-teal-50 text-slate-900 md:flex">
      <aside className="flex flex-wrap gap-2 bg-teal-950 p-4 text-white md:w-60 md:flex-col md:flex-nowrap">
        <p className="w-full p-2 text-xl font-extrabold">Gestion des absences</p>
        {pages.map(p => (
          <button key={p} onClick={() => { setPage(p); setErreur('') }}
            className={'rounded-xl px-4 py-2.5 text-left font-semibold ' + (page === p ? 'bg-white text-teal-950' : 'hover:bg-white/10')}>{p}</button>
        ))}
        <div className="p-2 text-sm text-teal-200 md:mt-auto">
          <p>{session.user.nom} ({session.user.role})</p>
          <button onClick={sortir} className="underline">Se déconnecter</button>
        </div>
      </aside>

      <main className="mx-auto w-full max-w-4xl space-y-5 p-4 md:p-8">
        <h1 className="text-3xl font-extrabold">{page}</h1>
        <Alerte texte={erreur} />

        {page === 'Tableau de bord' && <>
          <div className="grid gap-4 sm:grid-cols-3">
            {[['Étudiants', data.etudiants.length], ['Heures d’absence', heures(data.absences)], ['Heures non justifiées', heures(data.absences.filter(a => !a.justifiee))]].map(([t, v]) => (
              <div key={t} className="carte"><p className="text-4xl font-extrabold text-teal-700">{v}</p><p className="text-slate-600">{t}</p></div>
            ))}
          </div>
          <h2 className="text-lg font-extrabold">Dernières absences</h2>
          {lignes(liste.slice(0, 5))}
        </>}

        {page === 'Absences' && <>
          <form onSubmit={e => ajouter(e, 'absences')} className="carte grid gap-3 sm:grid-cols-2">
            <select name="etudiantId" required className="champ">
              <option value="">Choisir un étudiant</option>
              {data.etudiants.map(e => <option key={e.id} value={e.id}>{e.nom} ({e.classe})</option>)}
            </select>
            <input type="date" name="date" required className="champ" />
            <input type="number" name="heures" min="1" max="12" placeholder="Heures" required className="champ" />
            <input name="motif" placeholder="Motif (facultatif)" className="champ" />
            <button className="btn sm:col-span-2">Enregistrer l’absence</button>
          </form>
          <input value={filtre} onChange={e => setFiltre(e.target.value)} placeholder="Rechercher un étudiant" className="champ" />
          {lignes(liste)}
        </>}

        {page === 'Étudiants' && <>
          {estAdmin && <form onSubmit={e => ajouter(e, 'etudiants')} className="carte grid gap-3 sm:grid-cols-3">
            <input name="nom" placeholder="Nom complet" required className="champ" />
            <input name="classe" placeholder="Classe" required className="champ" />
            <button className="btn">Ajouter l’étudiant</button>
          </form>}
          {data.etudiants.map(e => (
            <div key={e.id} className="carte flex justify-between gap-3">
              <p><strong>{e.nom}</strong> ({e.classe}) : {heures(data.absences.filter(a => a.etudiantId === e.id))} h</p>
              <Retirer url={'etudiants/' + e.id} quoi={e.nom + ' et ses absences'} />
            </div>
          ))}
        </>}

        {page === 'Utilisateurs' && estAdmin && <>
          <form onSubmit={e => ajouter(e, 'utilisateurs')} className="carte grid gap-3 sm:grid-cols-2">
            <input name="nom" placeholder="Nom complet" required className="champ" />
            <input name="email" type="email" placeholder="E-mail" required className="champ" />
            <input name="motDePasse" type="password" placeholder="Mot de passe (8 caractères)" minLength={8} required autoComplete="new-password" className="champ" />
            <select name="role" className="champ"><option value="utilisateur">Utilisateur</option><option value="admin">Administrateur</option></select>
            <button className="btn sm:col-span-2">Créer le compte</button>
          </form>
          {data.utilisateurs.map(u => (
            <div key={u.id} className="carte flex flex-wrap justify-between gap-3">
              <p><strong>{u.nom}</strong>, {u.email} ({u.role})</p>
              {u.id !== session.user.id && <Retirer url={'utilisateurs/' + u.id} quoi={u.nom} />}
            </div>
          ))}
        </>}
      </main>
    </div>
  )
}
