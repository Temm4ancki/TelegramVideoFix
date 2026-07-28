import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import ffmpegStaticPath from 'ffmpeg-static';
import { env } from './env.js';

const execFileAsync = promisify(execFile);

let resolvedFfmpegPath; // cached
let cachedHwAccel; // cached: 'nvenc' | 'qsv' | 'vce' | null

/**
 * Picks which ffmpeg binary to use, in order of preference:
 *   1. FFMPEG_PATH from .env, if set (explicit override always wins)
 *   2. System ffmpeg on PATH (usually newer, better optimized, gets OS updates)
 *   3. The ffmpeg-static binary bundled as a dependency (guaranteed to work out of the box)
 * The result is cached for the process lifetime.
 */
export async function resolveFfmpegPath() {
    if (resolvedFfmpegPath) return resolvedFfmpegPath;

    if (env.ffmpegPathOverride) {
        await assertBinaryWorks(env.ffmpegPathOverride, 'FFMPEG_PATH from .env');
        resolvedFfmpegPath = env.ffmpegPathOverride;
        return resolvedFfmpegPath;
    }

    const systemFfmpegWorks = await binaryWorks('ffmpeg');
    if (systemFfmpegWorks) {
        console.log('Using system ffmpeg (found on PATH).');
        resolvedFfmpegPath = 'ffmpeg';
        return resolvedFfmpegPath;
    }

    if (!ffmpegStaticPath) {
        throw new Error('No system ffmpeg found on PATH and the bundled ffmpeg-static binary is unavailable for this platform.');
    }
    console.log('System ffmpeg not found, using the bundled ffmpeg-static binary.');
    resolvedFfmpegPath = ffmpegStaticPath;
    return resolvedFfmpegPath;
}

async function binaryWorks(binaryPath) {
    try {
        await execFileAsync(binaryPath, ['-version'], { timeout: 5000 });
        return true;
    } catch {
        return false;
    }
}

async function assertBinaryWorks(binaryPath, label) {
    if (!(await binaryWorks(binaryPath))) {
        throw new Error(`${label} does not point to a working ffmpeg binary: ${binaryPath}`);
    }
}

async function detectHardwareAcceleration() {
    if (cachedHwAccel !== undefined) return cachedHwAccel;

    const ffmpeg = await resolveFfmpegPath();
    try {
        const { stdout } = await execFileAsync(ffmpeg, ['-hwaccels'], { timeout: 10_000 });
        if (stdout.includes('cuda') || stdout.includes('nvenc')) cachedHwAccel = 'nvenc';
        else if (stdout.includes('qsv')) cachedHwAccel = 'qsv';
        else if (stdout.includes('vce') || stdout.includes('amf')) cachedHwAccel = 'vce';
        else cachedHwAccel = null;
    } catch (err) {
        console.warn(`Hardware acceleration detection failed, using software encoding: ${err.message}`);
        cachedHwAccel = null;
    }
    return cachedHwAccel;
}

const ENCODER_BY_ACCEL = {
    nvenc: 'h264_nvenc',
    qsv: 'h264_qsv',
    vce: 'h264_amf',
};

/**
 * Converts a video with ffmpeg using execFile (argument array, no shell),
 * so file paths with spaces or special characters can never break the command.
 * Automatically falls back to software encoding if hardware encoding fails at runtime.
 */
export async function convertVideo(input, output) {
    const ffmpeg = await resolveFfmpegPath();
    const hwAccel = await detectHardwareAcceleration();
    const encoder = ENCODER_BY_ACCEL[hwAccel];
    const timeout = env.convertTimeoutSeconds * 1000;
    const execOpts = { timeout, maxBuffer: 1024 * 1024 * 10 };

    const baseArgs = ['-y', '-i', input, '-threads', '1'];

    try {
        const args = encoder ? [...baseArgs, '-c:v', encoder, output] : [...baseArgs, output];
        await execFileAsync(ffmpeg, args, execOpts);
    } catch (err) {
        if (!encoder) throw new Error(`ffmpeg conversion failed: ${err.message}`);
        console.warn(`Hardware encoding (${encoder}) failed, retrying with software encoder: ${err.message}`);
        await execFileAsync(ffmpeg, [...baseArgs, output], execOpts);
    }
}

export async function logFfmpegSetup() {
    const ffmpeg = await resolveFfmpegPath();
    const hwAccel = await detectHardwareAcceleration();
    console.log(`ffmpeg binary: ${ffmpeg}`);
    console.log(`Hardware acceleration: ${hwAccel ?? 'none (software encoding)'}`);
}
