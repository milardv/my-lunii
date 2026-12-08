export type Chapter = { title: string; url: string; size: number; duration: number }

export type Voice = {
  kind: 'human' | 'synthetic' | 'unknown'
  /** Who reads: professional actors, volunteers, authors… */
  detail: string
  readers: string[]
}

/** A book that can be downloaded straight into the app. */
export type Book = {
  id: string
  title: string
  author: string
  summary: string
  age: string
  language: string
  source: { name: string; url: string; host: string }
  license: string
  voice: Voice
  duration: number
  downloadSize: number
  chapters: Chapter[]
  addedBy?: 'user'
}

/** A source to explore by hand (no direct download). */
export type ExternalSource = { id: string; name: string; url: string; voice: Voice; license: string; note: string }

export type Catalog = { books: Book[]; external: ExternalSource[]; updatedAt: string }

/** Size on the Lunii once converted (MP3 128 kbit/s). */
export const luniiSize = (book: Pick<Book, 'duration' | 'chapters'>) => Math.round(book.duration * 16_000 + book.chapters.length * 2 * 6_000 + 12_000)
