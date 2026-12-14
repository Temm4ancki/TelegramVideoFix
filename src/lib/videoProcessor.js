import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import axios from 'axios';
import { MessageFlags } from 'discord.js';
import { convertVideo } from './ffmpeg.js';
import { t } from './locales.js';
import { env } from './env.js';

const MAX_DOWNLOAD_BYTES = env.maxDownloadMb * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 30_000;

const VIDEO_URL_REGEX =
    /https?:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)\/attachments\/[\w-]+\/[\w-]+\/[\w.-]+\.(?:mp4|mov|webm)(\?\S*)?/i;

export function findVideoUrlInMessage(message) {
    const attachment = message.attachments?.find((a) => a.contentType?.startsWith('video/'));
    if (attachment) return attachment.url;

    const match = message.content?.match(VIDEO_URL_REGEX);
    return match ? match[0] : null;
}

async function downloadVideo(url, destPath) {
    const response = await axios({
        method: 'GET',
        url,
        responseType: 'stream',
        timeout: DOWNLOAD_TIMEOUT_MS,
        maxContentLength: MAX_DOWNLOAD_BYTES,
        maxBodyLength: MAX_DOWNLOAD_BYTES,
    });

    let downloaded = 0;
    const writer = fs.createWriteStream(destPath);

    return new Promise((resolve, reject) => {
        response.data.on('data', (chunk) => {
            downloaded += chunk.length;
            if (downloaded > MAX_DOWNLOAD_BYTES) {
                response.data.destroy();
                writer.destroy();
                reject(new Error('FILE_TOO_LARGE'));
            }
        });
        response.data.pipe(writer);
        writer.on('finish', resolve);
        writer.on('error', reject);
        response.data.on('error', reject);
    });
}

function cleanup(...files) {
    for (const file of files) {
        fs.rm(file, { force: true }, (err) => {
            if (err) console.error(`Failed to remove temp file ${file}: ${err.message}`);
        });
    }
}

/**
 * Downloads a video, converts it, and delivers it either to the channel or the user's DMs.
 * Uses a random job id (not the interaction id) so concurrent requests can never collide.
 */
export async function processVideo(interaction, url, tempDir, locale, { sendDM = false } = {}) {
    const jobId = crypto.randomUUID();
    const inputFile = path.join(tempDir, `${jobId}-input.mp4`);
    const outputFile = path.join(tempDir, `${jobId}-output.mp4`);

    try {
        await interaction.editReply({ content: t(locale, 'downloading_video') });
        await downloadVideo(url, inputFile);

        await interaction.editReply({ content: t(locale, 'converting_video') });
        await convertVideo(inputFile, outputFile);

        if (sendDM) {
            await interaction.user.send({ content: t(locale, 'video_converted'), files: [outputFile] });
            await interaction.editReply({ content: t(locale, 'video_sent_dm') });
        } else {
            await interaction.editReply({ content: t(locale, 'video_converted'), files: [outputFile] });
        }
    } catch (error) {
        const message =
            error.message === 'FILE_TOO_LARGE'
                ? t(locale, 'file_too_large', { limit: env.maxDownloadMb })
                : t(locale, 'error_occurred', { error: error.message });
        try {
            await interaction.editReply({ content: message });
        } catch {
            await interaction.followUp({ content: message, flags: MessageFlags.Ephemeral });
        }
    } finally {
        cleanup(inputFile, outputFile);
    }
}
