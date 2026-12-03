import db from "#db"
import moment from 'moment-timezone';
import { commands } from '../../lib/system/comandos.js';

export default {
  command: ['allmenu', 'help', 'menu', 'gojo', 'gojobot'],
  alias: ['allmenu', 'help', 'menu', 'gojo', 'gojobot'],
  category: 'info',
  desc: 'Muestra el menú completo de GOJO BOT 2.00',
  uso: '[categoria]',
  run: async ({ msg, sock, args, usedPrefix: prefix }) => {
    try {
      const now = new Date();
      const colombianTime = new Date(now.toLocaleString('en-US', { timeZone: 'America/Bogota' }));
      const fecha = colombianTime.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).replace(/,/g, '');
      const hora = moment.tz('America/Bogota').format('hh:mm A');

      const botname = 'GOJO BOT 2.00';
      const imageUrl = 'https://d0mwa043ankuvadx.public.blob.vercel-storage.com/nyx/bCEwzsQ.jpeg';
      const owner = 'GUS';

      const canalId = '120363411107378790@newsletter';
      const canalName = '✧ GOJO BOT 2.00 ✧';

      const botType = 'Principal';
      const allUsers = await db.getUser();
      const users = Object.keys(allUsers || {}).length || 0;

      const categoryArg = args[0]?.toLowerCase();
      const categories = {};
      for (const cmd of commands) {
        const category = (cmd.category || 'otros').toLowerCase().replace(/\s*\/\s*$/, '').trim();
        if (!categories[category]) categories[category] = [];
        categories[category].push(cmd);
      }

      const categoryOrder = [
        'gacha',      // 1ª categoría
        'economia',   // 2ª categoría
        'economy',
        'anime',      // 3ª categoría
        'stickers',
        'sticker',
        'download',
        'downloader',
        'descargas',
        'ia',
        'ai',
        'search',
        'grupo',
        'group',
        'grupos',
        'profile',
        'info',
        'utils',
        'sockets',
        'fun',
        'nsfw',
        'owner',
        'otros',
      ];

      const orderedCategories = Object.entries(categories).sort(([a], [b]) => {
        const idxA = categoryOrder.indexOf(a);
        const idxB = categoryOrder.indexOf(b);
        return (idxA === -1 ? 999 : idxA) - (idxB === -1 ? 999 : idxB);
      });

      if (categoryArg && !categories[categoryArg]) {
        const disponibles = orderedCategories.map(([c]) => `*${c}*`).join(' • ');
        return await msg.reply(
          `╭━━〔 ⚡ *CATEGORÍA NO ENCONTRADA* 〕━━╮\n` +
          `┃ ✦ La categoría *${categoryArg}* no existe.\n` +
          `┃ ◈ Disponibles: ${disponibles}\n` +
          `┃ ╰▸ Usa: *${prefix}menu*\n` +
          `╰━━━━━━━━━━━━━━━━━━━━━━╯`
        );
      }

      let menu =
`╔══════════════════════╗
     ⚡ *${botname}* ⚡
╚══════════════════════╝
╭┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄╮
┆ ✧ ¡Hola, *${msg.pushName || 'Usuario'}*!
┆ ✧ Bienvenido al *Infinito* ∞
╰┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄╯

┏━━〔 ✦ *INFORMACIÓN* ✦ 〕━━┓
┃ ◈ *Creador:* ${owner}
┃ ◈ *Tipo:* ${botType}
┃ ◈ *Fecha:* ${fecha}
┃ ◈ *Hora:* ${hora}
┃ ◈ *Usuarios:* ${users.toLocaleString()}
┃ ◈ *Comandos:* ${commands.length}
┗━━━━━━━━━━━━━━━━━━━━━━┛

    ❖ *MENÚ DE COMANDOS* ❖`;

      const catMeta = {
        info: { emoji: '✦', name: 'INFORMACIÓN' },
        download: { emoji: '📥', name: 'DESCARGAS' },
        downloader: { emoji: '📥', name: 'DESCARGAS' },
        descargas: { emoji: '📥', name: 'DESCARGAS' },
        fun: { emoji: '🎭', name: 'DIVERSIÓN' },
        group: { emoji: '👥', name: 'GRUPOS' },
        grupo: { emoji: '👥', name: 'GRUPOS' },
        grupos: { emoji: '👥', name: 'GRUPOS' },
        owner: { emoji: '👑', name: 'OWNER' },
        ai: { emoji: '🤖', name: 'INTELIGENCIA ARTIFICIAL' },
        ia: { emoji: '🤖', name: 'INTELIGENCIA ARTIFICIAL' },
        sticker: { emoji: '🏷️', name: 'STICKERS' },
        stickers: { emoji: '🏷️', name: 'STICKERS' },
        search: { emoji: '🔎', name: 'BÚSQUEDAS' },
        economia: { emoji: '💰', name: 'ECONOMÍA & JUEGOS' },
        economy: { emoji: '💰', name: 'ECONOMÍA & JUEGOS' },
        gacha: { emoji: '🎴', name: 'GACHA & WAIFUS' },
        nsfw: { emoji: '🔞', name: 'NSFW (+18)' },
        profile: { emoji: '🪪', name: 'PERFIL' },
        sockets: { emoji: '⚙️', name: 'SOCKETS & CONFIG' },
        utils: { emoji: '🛠️', name: 'UTILIDADES' },
        anime: { emoji: '✨', name: 'ANIME & ACCIONES' },
        otros: { emoji: '⚡', name: 'OTROS' },
      };

      for (const [category, cmds] of orderedCategories) {
        if (categoryArg && category !== categoryArg) continue;
        const meta = catMeta[category] || { emoji: '⚡', name: category.toUpperCase() };
        menu += `\n\n╭━━━〔 ${meta.emoji} *${meta.name}* 〕━━━╮\n`;
        cmds.forEach((cmd) => {
          const aliases = cmd.alias.map((a) => {
            const aliasClean = a.split(/[\/#!+.\-]+/).pop().toLowerCase();
            return `*${prefix}${aliasClean}*`;
          }).join(' • ');
          const usoClean = cmd.uso ? ` _${cmd.uso.replace(/_/g, '').trim()}_` : '';
          menu += `┃ ✦ ${aliases}${usoClean}\n┃ ╰▸ ${cmd.desc}\n`;
        });
        menu += `╰━━━━━━━━━━━━━━━━━━━━━━╯`;
      }

      menu +=
`\n\n╭┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄╮
┆ ∞ _"En el cielo y en la tierra,_
┆   _yo soy el único honrado."_
┆ ✦ *${botname}* • by *${owner}* ✦
╰┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄╯`;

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
      console.log(e);
      await msg.reply('⚡ Error al cargar el menú: ' + e.message);
    }
  },
};
