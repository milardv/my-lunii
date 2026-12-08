// Builds src/catalog/seed.json from archive.org (files, sizes) and LibriVox (readers).
// Usage: node scripts/build-catalog.mjs
import fs from 'node:fs'

const BOOKS = [
  ['contes_temps_passe_librivox', '5+', 'Le Petit Chaperon rouge, Cendrillon, le Chat botté, le Petit Poucet…'],
  ['contes_en_vers_librivox', '6+', 'Peau d’Âne, Grisélidis et les Souhaits ridicules, en vers.'],
  ['contesethistoirespreferesdesenfants_001_1003_librivox', '4+', 'Recueil de contes pour enfants, lus par plusieurs voix.'],
  ['contes_iletaitunefois_002_1104_librivox', '4+', 'Deuxième recueil de contes pour enfants, plusieurs voix.'],
  ['nouveaux_contes_de_fees_pour_les_petits_enfants_ezwa_0810_librivox', '5+', 'Contes de fées de la Comtesse de Ségur.'],
  ['contesdumagasindesenfants_1002_librivox', '6+', 'Contes de Madame Leprince de Beaumont, dont La Belle et la Bête.'],
  ['labelleetlabete_ezwa_1004_librivox', '7+', 'La version originale et longue de La Belle et la Bête.'],
  ['compilation_de_contes_1904_librivox', '6+', 'Contes de fées de Madame d’Aulnoy (L’Oiseau bleu, La Chatte blanche…).'],
  ['abcpetitscontes_1609_librivox', '5+', 'Petits contes courts, un par lettre de l’alphabet.'],
  ['fables_lafontaine_01_librivox', '6+', 'La Cigale et la Fourmi, Le Corbeau et le Renard… (livre 1).'],
  ['fables_lafontaine_02_librivox', '6+', 'Fables de La Fontaine, livre 2.'],
  ['fablesflorian_ezwa_1201_librivox', '6+', 'Fables de Florian.'],
  ['arbre_de_noel_2002_librivox', '6+', 'Contes et légendes de Noël venus de toute l’Europe.'],
  ['alice_au_pays_des_merveilles_1811_librivox', '7+', 'Alice au pays des merveilles, traduction française.'],
  ['heidi_cs_201101_librivox', '7+', 'Heidi, dans les montagnes suisses.'],
  ['tartarin_de_tarascon_ezwa_librivox', '9+', 'Les aventures comiques de Tartarin, de Daudet.'],
  ['lettres_de_mon_moulin_naf_0901_librivox', '9+', 'La chèvre de M. Seguin, Le secret de maître Cornille…'],
  ['tour_du_monde_en_80_jours_librivox', '9+', 'Phileas Fogg et Passepartout autour du monde.'],
]

const clean = (s) => String(s ?? '').replace(/&([a-z]+);/gi, (m, e) => ({ eacute: 'é', egrave: 'è', agrave: 'à', Agrave: 'À', icirc: 'î', ecirc: 'ê', ccedil: 'ç', ocirc: 'ô', ucirc: 'û', acirc: 'â', amp: '&', quot: '"', rsquo: '’', ugrave: 'ù', Eacute: 'É', euml: 'ë', iuml: 'ï' })[e] ?? m).replace(/<[^>]+>/g, '').trim()
const secs = (l) => (String(l).includes(':') ? String(l).split(':').reduce((a, b) => a * 60 + Number(b), 0) : Math.round(Number(l)))

const out = []
for (const [id, age, summary] of BOOKS) {
  const meta = await (await fetch(`https://archive.org/metadata/${id}`)).json()
  const m = meta.metadata
  const files = meta.files.filter((f) => f.name.endsWith('_64kb.mp3')).sort((a, b) => a.name.localeCompare(b.name))
  let readers = []
  let sectionTitles = []
  try {
    const title = Array.isArray(m.title) ? m.title[0] : m.title
    const lv = await (await fetch(`https://librivox.org/api/feed/audiobooks?title=${encodeURIComponent('^' + title.slice(0, 40))}&extended=1&format=json`)).json()
    const book = (lv.books ?? []).find((b) => String(b.url_iarchive).includes(id))
    readers = [...new Set((book?.sections ?? []).flatMap((s) => s.readers.map((r) => clean(r.display_name))))]
    sectionTitles = (book?.sections ?? []).map((s) => clean(s.title))
  } catch {}
  if (!readers.length) {
    const by = clean(m.description).match(/(?:lu(?:es)? (?:pour Librivox )?par|read by)\s+([^.\n(]+)/i)
    if (by) readers = by[1].split(/,| et /).map((s) => s.trim()).filter(Boolean)
  }
  const repair = (t) => {
    let x = clean(t)
    for (let i = 0; i < 6 && /Ã|Â/.test(x); i++) {
      try { const y = decodeURIComponent(escape(x)); if (y === x) break; x = y } catch { break }
    }
    return x.replace(/(?:Ã.|Â)+/g, '').replace(/\s+/g, ' ').trim()
  }
  const useSections = sectionTitles.length === files.length
  const chapters = files.map((f, i) => ({ title: (useSections ? sectionTitles[i] : repair(f.title).replace(/^\d+\s*[a-z]?\s*-\s*/i, '')) || f.name, url: `https://archive.org/download/${id}/${encodeURIComponent(f.name)}`, size: Number(f.size), duration: secs(f.length) }))
  out.push({
    id,
    title: clean(Array.isArray(m.title) ? m.title[0] : m.title),
    author: clean(Array.isArray(m.creator) ? m.creator.join(', ') : m.creator),
    summary,
    age,
    language: 'fr',
    source: { name: 'LibriVox', url: `https://archive.org/details/${id}`, host: 'archive.org' },
    license: 'Domaine public',
    voice: { kind: 'human', detail: 'Lecteurs bénévoles LibriVox (enregistrements humains, aucune synthèse)', readers },
    duration: chapters.reduce((n, c) => n + c.duration, 0),
    downloadSize: chapters.reduce((n, c) => n + c.size, 0),
    chapters,
  })
  console.log(out.at(-1).title, '·', chapters.length, 'pistes ·', readers.slice(0, 4).join(', '))
}
fs.writeFileSync(new URL('../src/catalog/seed.json', import.meta.url), JSON.stringify(out, null, 1))
