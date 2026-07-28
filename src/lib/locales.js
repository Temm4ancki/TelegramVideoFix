import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCALES_DIR = path.join(__dirname, '..', 'locales');
const FALLBACK_LOCALE = 'en';

function loadLocales() {
    const locales = {};
    for (const file of fs.readdirSync(LOCALES_DIR)) {
        if (!file.endsWith('.json')) continue;
        const name = path.basename(file, '.json');
        try {
            locales[name] = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, file), 'utf8'));
        } catch (err) {
            console.error(`Failed to parse locale file "${file}": ${err.message}`);
        }
    }
    if (!locales[FALLBACK_LOCALE]) {
        throw new Error(`locales/${FALLBACK_LOCALE}.json is required as the fallback locale.`);
    }
    return locales;
}

const locales = loadLocales();

/** Discord locale codes are like "ru", "uk", "en-US" -> we only care about the language part. */
export function getUserLocale(interaction) {
    const lang = interaction.locale?.split('-')[0];
    return locales[lang] || locales[FALLBACK_LOCALE];
}

/** Translates a key for a given locale object, with {placeholder} substitution and a safe fallback. */
export function t(locale, key, replacements = {}) {
    let str = locale?.[key] ?? locales[FALLBACK_LOCALE][key] ?? key;
    for (const [name, value] of Object.entries(replacements)) {
        str = str.replaceAll(`{${name}}`, String(value));
    }
    return str;
}

export const availableLocales = Object.keys(locales);
