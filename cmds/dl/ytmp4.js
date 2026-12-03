import { downloadYouTubeVideo, fetchMediaBuffer } from '../../lib/delirius.js'

const MAX_VIDEO_STREAM = 60 * 1024 * 1024

export default {
  command: ['ytmp4', 'ytv'],
  category: 'downloader',
  desc: 'Descarga un video de YouTube desde su enlace ultra rápido',
  run: async ({ msg, sock, text, command, usedPrefix: prefix }) => {
    if (!text) {
      return msg.reply(`⚡ *Uso:* ${prefix + command} <link de YouTube>`)
    }

    msg.react('🎬').catch(() => {})
    try {
      const dl = await downloadYouTubeVideo(text.trim(), '360')
      const videoBuf = await fetchMediaBuffer(dl.download, {
        timeout: 45_000,
        maxBytes: 120 * 1024 * 1024,
      })

      const safeTitle = (dl.title || 'video').replace(/[\\/:*?"<>|]/g, '').slice(0, 65) || 'video'
      const caption = `⚡ *GOJO YOUTUBE MP4*\n\n✦ *Título:* ${dl.title || 'Video'}\n◈ *Calidad:* ${dl.quality || '360p'}`

      await sock.sendMessage(
        msg.chat,
        videoBuf.length > MAX_VIDEO_STREAM
          ? { document: videoBuf, mimetype: 'video/mp4', fileName: `${safeTitle}.mp4`, caption }
          : { video: videoBuf, mimetype: 'video/mp4', fileName: `${safeTitle}.mp4`, caption },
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
