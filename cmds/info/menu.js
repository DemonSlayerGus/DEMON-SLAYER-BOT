import db from "#db"
import { getDevice } from '@whiskeysockets/baileys';
import moment from 'moment-timezone';
import { commands } from '../../lib/system/comandos.js';

export default {
  command: ['allmenu', 'help', 'menu', 'gojo', 'gojobot'],
  alias: ['allmenu', 'help', 'menu', 'gojo', 'gojobot'],
  category: 'info',
  desc: 'Muestra el menú completo de GOJO BOT 2.00',
  uso: '[categoria]',
  run: async ({ msg, sock, args, command, text, usedPrefix: prefix }) => {
    try {
      const now = new Date();
      const colombianTime = new Date(now.toLocaleString('en-US', { timeZone: 'America/Bogota' }));
      const fecha = colombianTime.toLocaleDateString('en-GB', {day: '2-digit',month: 'short',year: 'numeric'}).replace(/,/g, '');
      const hora = moment.tz('America/Bogota').format('hh:mm A');

      const botId = sock?.user?.id.split(':')[0] + '@s.whatsapp.net' || '';
      const botSettings = await db.getSettings(botId);
      const botname = 'GOJO BOT 2.00';
      const imageUrl = 'https://d0mwa043ankuvadx.public.blob.vercel-storage.com/nyx/bCEwzsQ.jpeg';
      const owner = 'GUS';

      const canalId = '120363411107378790@newsletter';
      const canalName = '✧ GOJO BOT 2.00 ✧';

      const botType = 'Principal';
      const allUsers = await db.getUser();
      const users = Object.keys(allUsers || {}).length || 0;

      let menu = `╭❤️ *${botname}* ❤️╮
*Hola ${msg.pushName}*
*Bienvenido al Menú*

╭─📜 *INFORMACIÓN* ─╮
│ 👑 *Owner:* ${owner}
│ 🤖 *Tipo:* ${botType}
│ 📅 *Fecha:* ${fecha}
│ 🕐 *Hora:* ${hora}
│ 👥 *Usuarios:* ${users.toLocaleString()}
╰──────────────────╯
✧ *MENÚ DE COMANDOS* ✧
`;

      const categoryArg = args[0]?.toLowerCase();
      const categories = {};
      for (const cmd of commands) {
        const category = cmd.category || 'otros';
        if (!categories[category]) categories[category] = []
        categories[category].push(cmd)
      }

      if (categoryArg && !categories[categoryArg]) {
        return await msg.reply(`🩸 La categoría *${categoryArg}* no existe.\nUsa: *${prefix}menu*`)
      }

      // 🗡️ Categorías — todo lo de economía aquí, sin rpg
      const catEmojis = {
        info: '📜',
        downloader: '📥',
        fun: '🎭',
        group: '👥',
        owner: '👑',
        ai: '🤖',
        sticker: '🏷️',
        search: '🔍',
        economia: '💰',
        gacha: '🎴',
        nsfw: '🔞',
        profile: '👤',
        sockets: '⚙️',
        utils: '🛠️',
        anime: '🎨',
        otros: '⚔️'
      }

      const catNamesDS = {
        info: '📜 INFORMACIÓN',
        downloader: '📥 DESCARGAS',
        fun: '🎭 DIVERSIÓN',
        group: '👥 GRUPOS',
        owner: '👑 OWNER',
        ai: '🤖 INTELIGENCIA ARTIFICIAL',
        sticker: '🏷️ STICKERS',
        search: '🔍 BÚSQUEDAS',
        economia: '💰 ECONOMÍA / JUEGOS',
        gacha: '🎴 GACHA / WAIFUS',
        nsfw: '🔞 NSFW',
        profile: '👤 PERFIL',
        sockets: '⚙️ SOCKETS / CONFIG',
        utils: '🛠️ UTILIDADES',
        anime: '🎨 ANIME / ACCIONES',
        otros: '⚔️ OTROS'
      }

      for (const [category, cmds] of Object.entries(categories)) {
        if (categoryArg && category.toLowerCase() !== categoryArg) continue;
        const catName = catNamesDS[category] || category.toUpperCase();
        const emoji = catEmojis[category] || '⚔️';
        menu += `\n╭─${emoji} *${catName}* ─╮\n`;
        cmds.forEach((cmd) => {
          const aliases = cmd.alias.map((a) => {
            const aliasClean = a.split(/[\/#!+.\-]+/).pop().toLowerCase()
            return `*${prefix}${aliasClean}*`
          }).join(' │ ')
          menu += `│ 🗡️ ${aliases}${cmd.uso? ` *${cmd.uso}*` : ''}\n│ └─ ${cmd.desc}\n`
        })
        menu += `╰──────────────────╯`
      }

      menu += `\n\n꒰ "En el cielo y en la tierra, yo soy el único honrado" ꒱\n✧ ${botname} | by ${owner} ✧`;

      await sock.sendMessage(msg.chat, {
        image: { url: imageUrl },
        caption: menu.trim(),
        contextInfo: {
          forwardingScore: 999,
          isForwarded: true,
          forwardedNewsletterMessageInfo: {
            newsletterJid: canalId,
            newsletterName: canalName,
            serverMessageId: -1,
          }
        }
      }, { quoted: msg });

    } catch (e) {
      console.log(e)
      await msg.reply('🩸 Error al cargar el menú: ' + e.message);
    }
  },
};
