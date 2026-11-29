# AA Daily Reflections

<a href="https://paladini.io/harness-score/guide/maturity-model#l0-%C2%B7-unharnessed" title="Harness Score — AI coding harness maturity"><img alt="Harness Score L0 (Unharnessed): measures AI-assisted development harness maturity with harness-score" src="https://paladini.github.io/harness-score/maturity/badge-l0.svg" height="20"></a>
A lightweight, efficient Node.js library to fetch Daily Reflections from Alcoholics Anonymous (AA). This library provides both programmatic access through a JavaScript API and command-line interface.

[![npm version](https://badge.fury.io/js/aa-daily-reflections.svg)](https://badge.fury.io/js/aa-daily-reflections)
[![JSR](https://jsr.io/badges/@paladini/aa-daily-reflections)](https://jsr.io/@paladini/aa-daily-reflections)
[![npm downloads](https://img.shields.io/npm/dm/aa-daily-reflections.svg)](https://www.npmjs.com/package/aa-daily-reflections)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-blue.svg)](https://www.typescriptlang.org/)
[![Node.js Version](https://img.shields.io/node/v/aa-daily-reflections.svg)](https://nodejs.org/)
[![GitHub stars](https://img.shields.io/github/stars/paladini/aa-daily-reflections-api.svg?style=social&label=Star)](https://github.com/paladini/aa-daily-reflections-api)
[![Bundle Size](https://img.shields.io/bundlephobia/minzip/aa-daily-reflections.svg)](https://bundlephobia.com/package/aa-daily-reflections)
[![Maintenance](https://img.shields.io/badge/Maintained%3F-yes-green.svg)](https://github.com/paladini/aa-daily-reflections-api/graphs/commit-activity)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](https://github.com/paladini/aa-daily-reflections-api/pulls)

## ⚠️ Important Notice

This library fetches content from the public [AA.org](https://aa.org) API. Please use it responsibly and consider the following:

- **Respect the source**: This content is copyrighted by Alcoholics Anonymous World Services, Inc.
- **Rate limiting**: Don't make excessive requests to avoid overloading their servers
- **Educational use**: This library is intended for personal, educational, and recovery support purposes
- **No warranty**: This is an unofficial library and comes with no guarantees

## 🚀 Installation

**npm:**

```bash
npm install aa-daily-reflections
```

**JSR** (TypeScript source; Deno, Bun, or Node via `jsr:` — npm package remains CommonJS):

```bash
npx jsr add @paladini/aa-daily-reflections
```

```ts
import { DailyReflections } from '@paladini/aa-daily-reflections';
```

## 📖 Usage

### JavaScript/TypeScript API

```javascript
const { DailyReflections } = require('aa-daily-reflections');

// Create instance (default language: English)
const reflections = new DailyReflections();

// Get today's reflection
const todayReflection = await reflections.getToday();
console.log(todayReflection);

// Get reflection for specific date
const reflection = await reflections.getReflection(6, 25); // June 25th
console.log(reflection);

// Change language
reflections.setLanguage('es'); // Spanish
const spanishReflection = await reflections.getToday();

// Create instance with specific language
const frenchClient = new DailyReflections('fr');
const frenchReflection = await frenchClient.getToday();
```

### TypeScript

```typescript
import DailyReflections, { DailyReflection, Language } from 'aa-daily-reflections';

const reflections = new DailyReflections('en');

const reflection: DailyReflection = await reflections.getReflection(12, 24);
console.log(`Title: ${reflection.title}`);
console.log(`Quote: ${reflection.quote}`);
console.log(`Reflection: ${reflection.reflection}`);
```

### Command Line Interface

```bash
# Get today's reflection
aa-daily

# Get specific date
aa-daily 06/25

# Get reflection in Spanish
aa-daily -l es

# Get specific date in French
aa-daily -d 12/24 -l fr

# Show help
aa-daily --help
```

## 🌍 Supported Languages

- **English** (`en`) - Default
- **Spanish** (`es`) - Español
- **French** (`fr`) - Français

## 📋 API Reference

### Class: DailyReflections

#### Constructor

```typescript
new DailyReflections(language?: Language)
```

- `language` (optional): Language code ('en', 'es', 'fr'). Default: 'en'

#### Methods

##### `getToday(): Promise<DailyReflection>`

Fetches today's daily reflection.

##### `getReflection(month: number, day: number): Promise<DailyReflection>`

Fetches the daily reflection for a specific date.

- `month`: Month number (1-12)
- `day`: Day number (1-31)

##### `setLanguage(language: Language): void`

Changes the language for future requests.

##### `getLanguage(): Language`

Returns the current language setting.

### Interface: DailyReflection

```typescript
interface DailyReflection {
  title: string;        // Title of the reflection
  date: string;         // Date in MM-DD format
  day: number;          // Day number
  month: number;        // Month number
  monthName: string;    // Month name
  quote: string;        // Main quote/passage
  reference: string;    // Source reference (book, page)
  reflection: string;   // Personal reflection text
  copyright: string;    // Copyright information
}
```

## 🛠️ Node.js Compatibility

This library supports:

- ✅ Node.js 22.x
- ✅ Node.js 20.x
- ✅ Node.js 18.x
- ✅ Node.js 16.x

**Note**: Node.js 18+ has built-in fetch. For Node.js 16, the library will attempt to use `node-fetch` if available, or provide clear error messages if not.

## 🏗️ Architecture

The library is structured for maintainability and clean separation of concerns:

```
src/
├── index.ts              # Main DailyReflections class
├── types.ts              # TypeScript interfaces
├── utils/                # Utility functions
│   ├── date.ts          # Date validation & helpers
│   ├── text.ts          # Text cleaning utilities
│   └── url.ts           # URL building
├── services/             # External services
│   └── http-client.ts   # HTTP request handling
└── parsers/              # HTML parsing
    └── reflection-parser.ts
```

Each module has focused responsibilities:
- **Utils**: Pure functions for common operations
- **Services**: Handle external dependencies (HTTP)
- **Parsers**: Transform API responses into clean data
- **Main class**: Orchestrates everything together

## 🌐 Web App

This repository also contains a web app for reading the reflections, served
from `docs/` with GitHub Pages (the `gh-pages` branch). It's plain HTML, CSS
and JavaScript (Bootstrap from a CDN), with no build step.

- **Reading**: today's reflection in 7 languages (EN, DE, ES, FR, JA, PT-BR,
  RU); previous/next, a date picker, random, arrow keys and swipes. The
  reflection data is in `docs/data/`; each language's file is downloaded once
  per visit and reused.
- **Transitions**: the article slides and fades between days without moving
  vertically, while the footer eases to its new position (all with
  `element.animate()` in `script.js`; reduced motion just swaps the text).
- **Installable**: `docs/sw.js` makes it installable and lets visited pages
  work offline.
- **Daily reminders**: from the bell button, users choose a time and weekdays
  and get a notification with that day's reflection title. GitHub Pages can't
  run code on a schedule, so a Cloudflare Worker in [`worker/`](worker/README.md)
  stores subscriptions and sends the Web Push messages.
- **Music**: optional background music (`docs/media/`, listed in
  `docs/data/music.json`, credits in `docs/media/CREDITS.md`). A track is only
  downloaded once it plays.

| File | What it does |
| ---- | ------------ |
| `docs/index.html` | Page markup, including the buttons and the reminder settings dialog |
| `docs/js/script.js` | Navigation, language switching, label fitting, transitions, music |
| `docs/js/notifications.js` | Reminder settings and push subscription |
| `docs/sw.js` | Offline caching; shows reminder notifications |
| `docs/css/style.css` | Styles |
| `docs/data/labels-*.json` | Interface text for each language (`<key>-abbr` is a short version used when the full one doesn't fit) |
| `docs/images/` | Icons, drawn in the text colour as CSS masks |

The service worker is network-first and only caches complete, readable
responses, so it can never serve a stale or unusable copy while online. If you
change what it caches, bump `CACHE` in `sw.js` so old caches are deleted.

To try it locally, serve `docs/` over HTTP, for example with
`python3 -m http.server 8080 --directory docs`. Reminders also work from
`http://localhost:8080`, which the worker allows.

## 🔧 Development

```bash
# Clone the repository
git clone https://github.com/paladini/aa-daily-reflections.git
cd aa-daily-reflections

# Install dependencies
npm install

# Build the project
npm run build

# Run linting
npm run lint

# Fix linting issues
npm run lint:fix
```

## 📝 Examples

### Basic Usage

```javascript
const { DailyReflections } = require('aa-daily-reflections');

async function example() {
  const reflections = new DailyReflections();
  
  try {
    const reflection = await reflections.getToday();
    
    console.log(`📅 ${reflection.monthName} ${reflection.day}`);
    console.log(`🎯 ${reflection.title}`);
    console.log(`💬 "${reflection.quote}"`);
    console.log(`📖 ${reflection.reference}`);
    console.log(`📝 ${reflection.reflection}`);
  } catch (error) {
    console.error('Error fetching reflection:', error.message);
  }
}

example();
```

### Error Handling

```javascript
const { DailyReflections } = require('aa-daily-reflections');

async function robustExample() {
  const reflections = new DailyReflections();
  
  try {
    const reflection = await reflections.getReflection(2, 30); // Invalid date
  } catch (error) {
    if (error.message.includes('not valid for month')) {
      console.log('Invalid date provided');
    } else if (error.message.includes('Failed to fetch')) {
      console.log('Network or API error');
    } else {
      console.log('Unexpected error:', error.message);
    }
  }
}
```

### Multiple Languages

```javascript
const { DailyReflections } = require('aa-daily-reflections');

async function multiLanguageExample() {
  const languages = ['en', 'es', 'fr'];
  
  for (const lang of languages) {
    const client = new DailyReflections(lang);
    const reflection = await client.getReflection(6, 25);
    
    console.log(`\n--- ${lang.toUpperCase()} ---`);
    console.log(reflection.title);
  }
}
```

## 📜 License

MIT License - see [LICENSE](LICENSE) file for details.

## 🤝 Contributing

Contributions are welcome! Please feel free to submit a Pull Request. For major changes, please open an issue first to discuss what you would like to change.

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/AmazingFeature`)
3. Commit your changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

## ⚠️ Disclaimer

This is an unofficial library. The Daily Reflections content is copyrighted by Alcoholics Anonymous World Services, Inc. This library simply provides a convenient interface to access publicly available content. Please respect their terms of service and use this tool responsibly.

## 🙏 Acknowledgments

- Alcoholics Anonymous World Services, Inc. for providing the Daily Reflections
- The AA community for their ongoing support and recovery resources
- All contributors who help improve this library

---

**Remember**: Recovery is a journey, and daily reflection is a powerful tool in that journey. Use this library to support your spiritual practice and growth. 🙏
