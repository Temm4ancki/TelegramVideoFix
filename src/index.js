import { Client, GatewayIntentBits, Events, ApplicationCommandType, MessageFlags } from 'discord.js';
import { ProxyAgent, setGlobalDispatcher } from 'undici';
import { bootstrap } from 'global-agent';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './lib/env.js';
import { getUserLocale, t } from './lib/locales.js';
import { processVideo, findVideoUrlInMessage } from './lib/videoProcessor.js';
import { logFfmpegSetup } from './lib/ffmpeg.js';

process.title = 'js.TelegramVideoFix';

if (env.proxyUrl) {
    bootstrap();
    global.GLOBAL_AGENT.HTTP_PROXY = env.proxyUrl;
    global.GLOBAL_AGENT.HTTPS_PROXY = env.proxyUrl;
    setGlobalDispatcher(new ProxyAgent(env.proxyUrl));
    console.log(`Using proxy: ${env.proxyUrl}`);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMP_DIR = path.join(__dirname, '..', 'temp');

const COMMANDS = [
    {
        name: 'fix',
        description: 'Download and convert a video from a URL',
        options: [{ name: 'url', type: 3, description: 'URL of the video', required: true }],
    },
    {
        name: 'fix_dm',
        description: "Download and convert a video, sending the result to the user's DMs",
        options: [{ name: 'url', type: 3, description: 'URL of the video', required: true }],
    },
    { name: 'Fix Video', type: ApplicationCommandType.Message },
    { name: 'Fix DM', type: ApplicationCommandType.Message },
];

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.DirectMessages,
    ],
});

//client.on(Events.Debug, (info) => console.log('[DEBUG]', info));
client.on(Events.Error, (err) => console.error('[CLIENT ERROR]', err));

process.on('uncaughtException', (error) => console.error('Uncaught Exception:', error));
process.on('unhandledRejection', (reason) => console.error('Unhandled Rejection:', reason));

function ensureTempDir() {
    if (!fs.existsSync(TEMP_DIR)) {
        fs.mkdirSync(TEMP_DIR, { recursive: true });
        return;
    }
    // Clear anything left behind by a previous crash/restart.
    for (const file of fs.readdirSync(TEMP_DIR)) {
        fs.rm(path.join(TEMP_DIR, file), { force: true }, () => {});
    }
}

client.once(Events.ClientReady, async () => {
    console.log(`Logged in as ${client.user.tag}`);
    ensureTempDir();
    await logFfmpegSetup();

    console.log('Registering commands...');
    await client.application.commands.set(COMMANDS);
    console.log('Commands registered.');
});

async function handleUrlCommand(interaction, locale, sendDM) {
    const url = interaction.options.getString('url');
    if (!url) {
        await interaction.editReply({ content: t(locale, 'no_url_provided') });
        return;
    }
    await processVideo(interaction, url, TEMP_DIR, locale, { sendDM });
}

async function handleContextMenuCommand(interaction, locale, sendDM) {
    const targetMessage = interaction.targetMessage;
    try {
        const referencedMessage = targetMessage.reference
            ? await targetMessage.fetchReference()
            : targetMessage;

        const url = findVideoUrlInMessage(referencedMessage);
        if (!url) {
            await interaction.editReply({ content: t(locale, 'no_video_found') });
            return;
        }
        await processVideo(interaction, url, TEMP_DIR, locale, { sendDM });
    } catch (error) {
        await interaction.editReply({ content: t(locale, 'error_occurred', { error: error.message }) });
    }
}

client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isCommand() && !interaction.isMessageContextMenuCommand()) return;

    const locale = getUserLocale(interaction);

    try {
        await interaction.reply({ content: t(locale, 'processing_request'), flags: MessageFlags.Ephemeral });
    } catch (err) {
        console.error('Failed to send initial reply:', err.message);
        return;
    }

    switch (interaction.commandName) {
        case 'fix':
            await handleUrlCommand(interaction, locale, false);
            break;
        case 'fix_dm':
            await handleUrlCommand(interaction, locale, true);
            break;
        case 'Fix Video':
            await handleContextMenuCommand(interaction, locale, false);
            break;
        case 'Fix DM':
            await handleContextMenuCommand(interaction, locale, true);
            break;
        default:
            break;
    }
});

function shutdown() {
    console.log('Shutting down...');
    client.destroy();
    process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

client.login(env.discordToken);
