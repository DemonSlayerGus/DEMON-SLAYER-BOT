import { downloadYouTubeVideo } from '../../lib/delirius.js'

export default {
  command: ['ytmp4', 'ytv'],
  category: 'downloader',
  desc: 'Descarga un video de YouTube desde su enlace con Delirius API',
  run: async ({ msg, sock, text, command, usedPrefix: prefix }) => {
    if (!text) {
      return msg.reply(`⚡ *Uso:* ${prefix + command} <link de YouTube>`)
    }

    msg.react('⏳').catch(() => {})
    try {
      const dl = await downloadYouTubeVideo(text.trim(), '360p')

      await sock.sendMessage(
        msg.chat,
        {
          video: { url: dl.download },
          mimetype: 'video/mp4',
          caption: `⚡ *GOJO YOUTUBE MP4*\n\n✦ *Título:* ${dl.title || 'Video'}\n◈ *Autor:* ${dl.author || 'Desconocido'}\n◈ *Calidad:* ${dl.quality || '360p'}`,
        },
        { quoted: msg }
      )

      msg.react('✅').catch(() => {})
    } catch (e) {
      console.error('[YTMP4 ERROR]', e)
      msg.react('❌').catch(() => {})
      msg.reply(`❌ No se pudo descargar el video:\n> ${e.message}`)
    }
  },
}
