export interface QuoteItem {
  id: string;
  text: string;
  author: string;
  category: string;
  source?: string;
  isCustom?: boolean;
  createdAt?: string;
  updatedAt?: string;
  deletedAt?: string;
}

export interface QuoteCategory {
  id: string;
  name: string;
  color: string;
  order: number;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

const DEFAULT_CATEGORY_SHIP_DATE = '2026-11-23T00:00:00.000Z';

export const DEFAULT_QUOTE_CATEGORIES: QuoteCategory[] = [
  {
    id: 'wisdom',
    name: 'Wisdom',
    color: 'amber',
    order: 0,
    isDefault: true,
    createdAt: DEFAULT_CATEGORY_SHIP_DATE,
    updatedAt: DEFAULT_CATEGORY_SHIP_DATE,
  },
  {
    id: 'discipline',
    name: 'Discipline',
    color: 'rose',
    order: 1,
    isDefault: true,
    createdAt: DEFAULT_CATEGORY_SHIP_DATE,
    updatedAt: DEFAULT_CATEGORY_SHIP_DATE,
  },
  {
    id: 'health',
    name: 'Health',
    color: 'mint',
    order: 2,
    isDefault: true,
    createdAt: DEFAULT_CATEGORY_SHIP_DATE,
    updatedAt: DEFAULT_CATEGORY_SHIP_DATE,
  },
  {
    id: 'focus',
    name: 'Focus',
    color: 'sky',
    order: 3,
    isDefault: true,
    createdAt: DEFAULT_CATEGORY_SHIP_DATE,
    updatedAt: DEFAULT_CATEGORY_SHIP_DATE,
  },
  {
    id: 'mindset',
    name: 'Mindset',
    color: 'lavender',
    order: 4,
    isDefault: true,
    createdAt: DEFAULT_CATEGORY_SHIP_DATE,
    updatedAt: DEFAULT_CATEGORY_SHIP_DATE,
  },
  {
    id: 'stoicism',
    name: 'Stoicism',
    color: 'orchid',
    order: 5,
    isDefault: true,
    createdAt: DEFAULT_CATEGORY_SHIP_DATE,
    updatedAt: DEFAULT_CATEGORY_SHIP_DATE,
  },
  {
    id: 'habits',
    name: 'Habits',
    color: 'peach',
    order: 6,
    isDefault: true,
    createdAt: DEFAULT_CATEGORY_SHIP_DATE,
    updatedAt: DEFAULT_CATEGORY_SHIP_DATE,
  },
];

/**
 * Minimal first-paint seed quotes (one per default category) copied verbatim from
 * quotesData.json so initial boot does not pull the 505 KB catalog into the entry chunk.
 * Full catalog loads lazily via `loadCuratedQuotes()`.
 */
export const INITIAL_FALLBACK_QUOTES: QuoteItem[] = [
  {
    id: 'q_1',
    text: 'You have a right to perform your prescribed duty, but never to the fruits of action. Never let the fruits of action be your motive, nor be attached to inaction.',
    author: 'Bhagavad Gita',
    category: 'discipline',
    source: 'Chapter 2, Verse 47',
  },
  {
    id: 'q_2',
    text: 'Perform your duties with an even mind, abandoning all attachment to success or failure. Such equanimity is called Yoga.',
    author: 'Bhagavad Gita',
    category: 'mindset',
    source: 'Chapter 2, Verse 48',
  },
  {
    id: 'q_3',
    text: 'Endowed with wisdom, rid yourself of both good and bad deeds in this life. Strive for Yoga, for Yoga is skill in action.',
    author: 'Bhagavad Gita',
    category: 'focus',
    source: 'Chapter 2, Verse 50',
  },
  {
    id: 'q_4',
    text: 'One whose mind remains unperturbed in sorrow, who is free from craving for pleasure, and from whom attachment, fear, and anger have departed, is called a sage of steady wisdom.',
    author: 'Bhagavad Gita',
    category: 'stoicism',
    source: 'Chapter 2, Verse 56',
  },
  {
    id: 'q_5',
    text: 'From anger arises confusion of the mind; from confusion comes loss of memory; from loss of memory comes ruin of intellect, and from ruin of intellect a person perishes.',
    author: 'Bhagavad Gita',
    category: 'wisdom',
    source: 'Chapter 2, Verse 63',
  },
  {
    id: 'q_9',
    text: 'Yoga is not for one who eats too much or eats too little, nor for one who sleeps too much or stays awake too long. For one who is temperate in eating and recreation, regulated in work, and moderate in sleep and wakefulness, Yoga destroys all sorrow.',
    author: 'Bhagavad Gita',
    category: 'health',
    source: 'Chapter 6, Verses 16-17',
  },
  {
    id: 'q_11',
    text: 'Undoubtedly, the mind is restless and difficult to curb, but it can be mastered through persistent practice (abhyasa) and detachment (vairagya).',
    author: 'Bhagavad Gita',
    category: 'habits',
    source: 'Chapter 6, Verse 35',
  },
];

let cachedCuratedQuotes: QuoteItem[] | null = null;
let inflightQuotesPromise: Promise<QuoteItem[]> | null = null;

function filterCuratedQuotes(raw: QuoteItem[]): QuoteItem[] {
  return raw.filter(
    q => !/mother\s*teresa/i.test(q.author || '') && !/mother\s*teresa/i.test(q.text || '')
  );
}

/**
 * Returns the full curated catalog if already lazy-loaded, otherwise the compact
 * 7-quote fallback list for instant synchronous first paint.
 */
export function getLoadedCuratedQuotes(): QuoteItem[] {
  return cachedCuratedQuotes ?? INITIAL_FALLBACK_QUOTES;
}

export function isCuratedQuotesLoaded(): boolean {
  return cachedCuratedQuotes !== null;
}

/**
 * Dynamically imports the 505 KB curated quotes JSON chunk once and caches it in memory.
 */
export function loadCuratedQuotes(): Promise<QuoteItem[]> {
  if (cachedCuratedQuotes) {
    return Promise.resolve(cachedCuratedQuotes);
  }
  if (!inflightQuotesPromise) {
    inflightQuotesPromise = import('./quotesData.json')
      .then(mod => {
        const raw = (mod.default || mod) as QuoteItem[];
        const filtered = filterCuratedQuotes(Array.isArray(raw) ? raw : INITIAL_FALLBACK_QUOTES);
        cachedCuratedQuotes = filtered;
        return filtered;
      })
      .catch(err => {
        inflightQuotesPromise = null;
        throw err;
      });
  }
  return inflightQuotesPromise;
}

/**
 * Returns a deterministic pair of 2 daily quotes based on the current date,
 * ensuring 2 fresh, impactful quotes every single day.
 */
export function getDailyQuotesPair(offset: number = 0): [QuoteItem, QuoteItem] {
  const pool = getLoadedCuratedQuotes();
  if (pool.length === 0) {
    const fallback: QuoteItem = {
      id: 'q_fallback',
      text: 'Every action you take is a vote for the person you wish to become.',
      author: 'James Clear',
      category: 'habits',
      source: 'Atomic Habits',
    };
    return [fallback, fallback];
  }

  const today = new Date();
  const dayOfYear = Math.floor(
    (today.getTime() - new Date(today.getFullYear(), 0, 0).getTime()) / 86400000
  );

  const idx1 = (dayOfYear * 2 + offset) % pool.length;
  const idx2 = (dayOfYear * 2 + 1 + offset) % pool.length;

  return [pool[idx1], pool[idx2]];
}

export function getRandomQuote(): QuoteItem {
  const pool = getLoadedCuratedQuotes();
  const index = Math.floor(Math.random() * pool.length);
  return pool[index];
}
