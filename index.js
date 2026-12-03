import "./settings.js";
import "#db";
import handler from '#handler';
import events from '#events';
import makeWASocket, { Browsers, makeCacheableSignalKeyStore, useMultiFileAuthState, fetchLatestBaileysVersion, jidDecode, DisconnectReason, proto } from '@whiskeysockets/baileys';
import pino from "pino";
import qrcode from "qrcode-terminal";
import chalk from "chalk";
import fs from "fs";
import path from "path";
import readlineSync from "readline-sync";
import { smsg, getCachedMeta, setCachedMeta } from "#serialize";
import cmdsLoader from '#cmdsloader';
import { startSubBot } from '#cmds/socket/subbot';
import db from '#db';

const log = {
  info: (msg) => console.log(chalk.bgBlue.white.bold(` INFO `), chalk.white(msg)),
  success: (msg) => console.log(chalk.bgGreen.white.bold(` SUCCESS `), chalk.greenBright(msg)),
  warn: (msg) => console.log(chalk.bgYellowBright.blueBright.bold(` WARNING `), chalk.yellow(msg)),
  error: (msg) => console.log(chalk.bgRed.white.bold(` ERROR `), chalk.redBright(msg))
};

let phoneNumber = "";
let phoneInput = "";
let lineM = '⋯ ⋯ ⋯ ⋯ ⋯ ⋯ ⋯ ⋯ 》'
const methodCodeQR = process.argv.includes("--qr");
const methodCode = process.argv.includes("code");

function normalizePhone(input) {
  let s = String(input).replace(/\D/g, '');
  if (!s) return '';
  if (s.startsWith('0')) s = s.replace(/^0+/, '');
  if (s.length === 10 && s.startsWith('3')) s = '57' + s; // Colombia
  return s;
}

console.log(chalk.blue.bold('\n INICIANDO SISTEMA...'))
console.log(chalk.cyan(`
      GOJO BOT 2.00 | Wa Bot
     Powered by Baileys v6.7.0
`))

const BOT_TYPES = [
  { name: 'SubBot', folder: './Sessions/Subs', starter: startSubBot }
]

if (!fs.existsSync('./lib/system/tmp')) fs.mkdirSync('./lib/system/tmp', { recursive: true });
global.conns = global.conns || [];
global.muteados = global.muteados || {}; // PARA EL MUTE
const reconnecting = new Set();
const msgStore = new Map();
const msgLimit = 500;

async function loadBots() {
  for (const { name, folder, starter } of BOT_TYPES) {
    if (!fs.existsSync(folder)) continue;
    const botIds = fs.readdirSync(folder);
    for (const userId of botIds) {
      const sessionPath = path.join(folder, userId);
      const credsPath = path.join(sessionPath, 'creds.json');
      if (!fs.existsSync(credsPath)) continue;
      if (global.conns.some((conn) => conn.userId === userId)) continue;
      if (reconnecting.has(userId)) continue;
      try {
        reconnecting.add(userId);
        await starter(null, null, '', false, userId, '');
      } catch (e) {
        console.log(chalk.gray(`[ loadBots ] Error iniciando ${name} ${userId}: ${e?.message || e}`));
        reconnecting.delete(userId);
      }
      await new Promise((res) => setTimeout(res, 2500));
    }
  }
}

async function initDB() {
  try {
    db.initDB()
    db.clearCache('user')
    db.clearCache('chat')
    db.clearCache('set')
    db.clearCache('chatuser')
    db.clearCache('packsticker')
    log.info('Base de datos inicializada.')
  } catch (e) {
    log.error(`Error DB: ${e.message}`)
  }
}

function clearSession() {
  try {
    const sessionDir = './Sessions/Owner';
    if (!fs.existsSync(sessionDir)) return;
    for (const file of fs.readdirSync(sessionDir)) {
      try { fs.unlinkSync(path.join(sessionDir, file)); } catch {}
    }
    log.warn('Sesión del principal eliminada — reiniciando para vincular de nuevo...');
  } catch (e) {
    log.error(`clearSession → ${e?.message || e}`);
  }
}

let opcion;
if (methodCodeQR) {
  opcion = "1";
} else if (methodCode) {
  opcion = "2";
  if (!phoneNumber) {
    console.log(chalk.bold.redBright(`\nPor favor, Ingrese el número de WhatsApp.\n${chalk.bold.yellowBright("Ejemplo: +57301XXXXXXX")}\n${chalk.bold.magentaBright('---> ')}`));
    phoneInput = readlineSync.question("");
    phoneNumber = normalizePhone(phoneInput);
  }
} else if (!fs.existsSync("./Sessions/Owner/creds.json")) {
  opcion = readlineSync.question(`╭${lineM}
┊ ${chalk.blueBright('╭┅')}
┊ ${chalk.blueBright('┊')} ${chalk.blue.bgBlue.bold.cyan('METODO DE VINCULACION')}
┊ ${chalk.blueBright('╰┅┅┅┅┅┅')}
┊ ${chalk.blueBright('╭┅┅┅┅┅')}
┊ ${chalk.blueBright('┊')} ${chalk.green.bgMagenta.bold.yellow('COMO DESEA CONECTARSE?')}
┊ ${chalk.blueBright('┊')} ${chalk.bold.redBright('=> Opcion 1:')} ${chalk.greenBright('Codigo QR.')}
┊ ${chalk.blueBright('┊')} ${chalk.bold.redBright('=> Opcion 2:')} ${chalk.greenBright('Codigo de 8 digitos.')}
┊ ${chalk.blueBright('╰┅')}
┊ ${chalk.blueBright('╭┅')}
┊ ${chalk.blueBright('┊')} ${chalk.italic.magenta('Escriba solo el numero de')}
┊ ${chalk.blueBright('┊')} ${chalk.italic.magenta('la opcion para conectarse.')}
┊ ${chalk.blueBright('╰┅┅┅┅┅┅┅┅┅┅')}
╰${lineM}\n${chalk.bold.magentaBright('---> ')}`);
  while (!/^[1-2]$/.test(opcion)) {
    console.log(chalk.bold.redBright(`No se permiten numeros que no sean 1 o 2`));
    opcion = readlineSync.question("--> ");
  }
  if (opcion === "2") {
    console.log(chalk.bold.redBright(`\nPor favor, Ingrese el número de WhatsApp.\n${chalk.bold.yellowBright("Ejemplo: +57301XXXXXXX")}\n${chalk.bold.magentaBright('---> ')}`));
    phoneInput = readlineSync.question("");
    phoneNumber = normalizePhone(phoneInput);
  }
}

let bootTime = Date.now();
let reconexion = 0;
let botReady = false;
let isRestarting = false;
const retriesLimit = 15;

async function warmupGroups(sock) {
  try {
    const allChats = db.getChat()
    const chatIds = allChats.map(c => c.id).filter(id => typeof id === 'string' && id.endsWith('@g.us')).slice(0, 50)
    if (!chatIds.length) return
    console.log(chalk.gray(`[ ✿ ] Precargando metadata de ${chatIds.length} grupos...`))
    const t = Date.now()
    await Promise.allSettled(chatIds.map(async id => {
      try {
        const meta = await sock.groupMetadata(id)
        if (meta) setCachedMeta(id, meta)
      } catch {}
    }))
    console.log(chalk.gray(`[ ✿ ] Warmup completado en ${Date.now() - t}ms`))
  } catch (e) {
    console.log(chalk.gray(`[ ✿ ] warmupGroups → ${e?.message || e}`))
  }
}

export async function startBot() {
  if (isRestarting) return;
  isRestarting = true;
  bootTime = Date.now();
  const { state, saveCreds } = await useMultiFileAuthState('./Sessions/Owner');
  const { version } = await fetchLatestBaileysVersion();
  console.info = () => {};
  console.debug = () => {};

  const sock = makeWASocket({
    version,
    logger: pino({ level: 'silent' }),
    browser: Browsers.macOS('Chrome'),
    printQRInTerminal: false,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'silent' }))
    },
    markOnlineOnConnect: false,
    syncFullHistory: false,
    shouldSyncHistoryMessage: () => false,
    downloadHistory: false,
    syncReceipts: false,
    generateHighQualityLinkPreview: true,
    shouldIgnoreJid: (jid) => jid.endsWith('@broadcast'),
    keepAliveIntervalMs: 25_000,
    emitOwnEvents: false,
    retryRequestDelayMs: 2000,
    maxMsgRetries: 5,
    getMessage: async (key) => msgStore.get(key.remoteJid + ':' + key.id),
  });

  global.sock = sock;
  sock.ev.on("creds.update", saveCreds);

  sock.sendText = (jid, text, quoted = "", options) => sock.sendMessage(jid, { text,...options }, { quoted });

  sock.decodeJid = (jid) => {
    if (!jid) return jid;
    if (/:\d+@/gi.test(jid)) {
      const decode = jidDecode(jid) || {};
      return (decode.user && decode.server && decode.user + "@" + decode.server) || jid;
    }
    return jid;
  };

  // CÓDIGO DE 8 DÍGITOS
  if (opcion === "2" &&!state.creds.registered) {
    await new Promise(resolve => setTimeout(resolve, 3000));
    try {
      let code = await sock.requestPairingCode(phoneNumber);
      code = code.match(/.{1,4}/g)?.join("-") || code;
      console.log(chalk.bold.white(chalk.bgMagenta(` Código de emparejamiento: `)), chalk.bold.green(code));
      console.log(chalk.yellow(`Ve a WhatsApp > Dispositivos vinculados > Vincular con número`));
    } catch (err) {
      console.log(chalk.red("Error al generar código:"), err);
    }
  }

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (!botReady) return;
    if (type!== 'notify') return;
    for (const msg of messages) {

      // ===== ANTI MUTE START =====
      global.muteados = global.muteados || {}
      let chat = msg.key.remoteJid
      let sender = msg.key.participant || msg.key.remoteJid
      let isGroup = chat.endsWith('@g.us')

      if (isGroup && global.muteados[chat]?.includes(sender)) {
        try {
          await sock.sendMessage(chat, { delete: msg.key })
        } catch(e) {}
        continue // no procesa el mensaje
      }
      // ===== ANTI MUTE END =====

      if (msg?.message && msg?.key?.id) {
        const sid = msg.key.remoteJid + ':' + msg.key.id;
        msgStore.set(sid, msg.message);
        if (msgStore.size > msgLimit) msgStore.delete(msgStore.keys().next().value);
      }
      try {
        if (!msg?.message || msg.key?.remoteJid === "status@broadcast") continue;
        if ((msg.messageTimestamp * 1000) < bootTime - 15_000) continue;
        if (msg.message.ephemeralMessage) msg.message = msg.message.ephemeralMessage.message;
        const m = await smsg(sock, msg);
        if (typeof handler === 'function') handler(sock, m, messages).catch((err) => console.error('[ ✿ ] Main Owner »', err?.message));
      } catch (err) {
        console.error('Error:', err);
      }
    }
  });

  try { await events(sock, null); } catch (err) { console.log(chalk.gray(`[ EVENT ERROR ] → ${err}`)); }

  sock.ev.on("connection.update", async (update) => {
    const { qr, connection, lastDisconnect, isNewLogin, receivedPendingNotifications } = update;

    if (qr && opcion == '1') {
      console.log(chalk.green.bold("[ ✿ ] Escanea este código QR"));
      qrcode.generate(qr, { small: true });
    }

    if (connection === "open") {
      bootTime = Date.now();
      reconexion = 0;
      isRestarting = false;
      const userName = sock.user.name || "Desconocido";
      log.success(`Conectado a: ${userName}`);
      if (!botReady) {
        botReady = true;
        warmupGroups(sock);
      }
    }

    if (isNewLogin) log.info("Nuevo dispositivo detectado");

    if (receivedPendingNotifications === true) {
      log.warn("Sincronizando... espera máximo 1 minuto.");
      setTimeout(() => log.info("Sincronización completada"), 60000);
      sock.ev.flush();
    }

    if (connection === "close") {
      const reason = lastDisconnect?.error?.output?.statusCode || 0;
      if ([DisconnectReason.loggedOut, DisconnectReason.forbidden, DisconnectReason.multideviceMismatch].includes(reason)) {
        log.warn(`Principal desvinculado (${reason}) — limpiando sesión y reiniciando...`);
        botReady = false;
        isRestarting = false;
        clearSession();
        process.exit(1);
      }
      if (reason === DisconnectReason.connectionReplaced) {
        log.warn("Conexión reemplazada — cerrá la otra sesión antes de reconectar.");
        isRestarting = false;
        return;
      }
      reconexion++;
      if (reconexion > retriesLimit) {
        log.error(`Demasiados reintentos (${retriesLimit}) — limpiando sesión...`);
        botReady = false;
        reconexion = 0;
        isRestarting = false;
        clearSession();
        process.exit(1);
      }
      const delay = Math.min(3000 * reconexion, 30000);
      log.warn(`Desconexión (${reason}), reconectando en ${delay / 1000}s...`);
      isRestarting = false;
      setTimeout(startBot, delay);
    }
  });
}

(async () => {
  await initDB();
  await cmdsLoader();
  loadBots();
  await startBot();
})();