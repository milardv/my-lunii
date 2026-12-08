import type { ExternalSource } from './types'

export const EXTERNAL: ExternalSource[] = [
  {
    id: 'radio-canada',
    name: 'Radio-Canada OHdio (livres audio jeunesse)',
    url: 'https://ici.radio-canada.ca/ohdio',
    voice: { kind: 'human', detail: 'Comédiens professionnels, parfois les auteurs eux-mêmes', readers: [] },
    license: 'Écoute gratuite, droits réservés : vérifier si le téléchargement est permis',
    note: 'Chercher « livres audio jeunesse » sur OHdio ; écoute en ligne, pas de téléchargement direct garanti.',
  },
  {
    id: 'litteratureaudio',
    name: 'Littérature Audio',
    url: 'https://www.litteratureaudio.com/',
    voice: { kind: 'human', detail: 'Lecteurs bénévoles (association Des Livres à Lire et à Entendre)', readers: [] },
    license: 'Textes du domaine public, MP3 gratuits',
    note: 'Télécharge le MP3 sur le site, puis importe-le dans l’atelier.',
  },
  {
    id: 'audiocite',
    name: 'Audiocité',
    url: 'https://www.audiocite.net/',
    voice: { kind: 'human', detail: 'Lecteurs bénévoles', readers: [] },
    license: 'Gratuit ; certains textes sont pour adultes, regarder chaque fiche',
    note: 'Rubriques contes et jeunesse ; MP3 à importer dans l’atelier.',
  },
  {
    id: 'bibliboom',
    name: 'Bibliboom',
    url: 'http://www.bibliboom.com/',
    voice: { kind: 'human', detail: 'Lecteurs amateurs', readers: [] },
    license: 'Domaine public, sans compte',
    note: 'Environ 300 titres ; MP3 à importer dans l’atelier.',
  },
]
