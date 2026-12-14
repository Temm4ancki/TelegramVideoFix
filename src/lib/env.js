import 'dotenv/config';

function required(name) {
    const value = process.env[name];
    if (!value || !value.trim()) {
        throw new Error(`Missing required environment variable: ${name}. Did you create a .env file from .env.example?`);
    }
    return value.trim();
}

function optionalNumber(name, fallback) {
    const raw = process.env[name];
    if (!raw) return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const env = {
    discordToken: required('DISCORD_TOKEN'),
    ffmpegPathOverride: process.env.FFMPEG_PATH?.trim() || null,
    maxDownloadMb: optionalNumber('MAX_DOWNLOAD_MB', 100),
    convertTimeoutSeconds: optionalNumber('CONVERT_TIMEOUT_SECONDS', 300),
    proxyUrl: process.env.PROXY_URL?.trim() || null,
};
