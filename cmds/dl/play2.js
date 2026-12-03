import { searchYouTube, downloadYouTubeVideo, fetchMediaBuffer } from '../../lib/delirius.js'

const MAX_VIDEO_STREAM = 60 * 1024 * 1024 // >60MB se envía como documento

export default {
  command: ['play2', 'playvideo', 'video', 'mp4'],
  category: 'downloader',
  desc: 'Busca y descarga videos MP4 de YouTube ultra rápido',
  run: async ({ msg, sock, args, command, usedPrefix: prefix }) => {
    try {
      if (!args[0]) {
        return msg.reply(
`╭━━〔 🎬 *GOJO VIDEO* ⚡ 〕━━╮
┃ ✦ Escribe el nombre o link del video.
┃ ◈ *Ejemplo:* ${prefix + command} Gojo vs Sukuna
┃ ◈ *En HD:* ${prefix + command} --hd Gojo vs Sukuna
╰━━━━━━━━━━━━━━━━━━━━━━╯`
        )
      }

      const wantHd = args.includes('--hd') || args.includes('-hd')
      const query = args.filter(a => a !== '--hd' && a !== '-hd').join(' ').trim()
      if (!query) return msg.reply(`⚡ Escribe el nombre o link del video.`)

      msg.react('🎬').catch(() => {})

      const quality = wantHd ? '720' : '360'

      // Si viene link directo (ej. al tocar el botón de .play), arranca descarga SIN esperar búsqueda
      const directMatch = query.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/|v\/))([a-zA-Z0-9_-]{11})/)
      let ytUrl = directMatch ? `https://youtu.be/${directMatch[1]}` : null
      let video = null

      if (!ytUrl) {
        video = await searchYouTube(query)
        if (!video) {
          msg.react('❌').catch(() => {})
          return msg.reply('⚡ No encontré resultados para tu búsqueda.')
        }
        const idM = String(video.url).match(/(?:youtu\.be\/|v=|shorts\/|embed\/)([a-zA-Z0-9_-]{11})/)
        ytUrl = idM ? `https://youtu.be/${idM[1]}` : video.url
      }

      // Descargar directo (si vino del botón de .play, el enlace MP4 ya está precalentado en caché)
      const dl = await downloadYouTubeVideo(ytUrl, quality)
      const videoBuf = await fetchMediaBuffer(dl.download, {
        timeout: 45_000,
        maxBytes: 120 * 1024 * 1024,
      })

      const finalTitle = dl.title || video?.title || 'Video de YouTube'
      const safeTitle = finalTitle.replace(/[\\/:*?"<>|]/g, '').slice(0, 65) || 'video'
      const caption =
`╭━━〔 🎬 *GOJO VIDEO* ⚡ 〕━━╮
┃ ✦ *Título:* ${finalTitle}
${video?.author ? `┃ ◈ *Canal:* ${video.author}\n` : ''}${video?.duration || dl.duration ? `┃ ◈ *Duración:* ${video?.duration || dl.duration}\n` : ''}┃ ◈ *Calidad:* ${dl.quality || `${quality}p`}
╰━━━━━━━━━━━━━━━━━━━━━━╯`

      const asDoc = videoBuf.length > MAX_VIDEO_STREAM
      await sock.sendMessage(
        msg.chat,
        asDoc
          ? {
              document: videoBuf,
              mimetype: 'video/mp4',
              fileName: `${safeTitle}.mp4`,
              caption,
            }
          : {
              video: videoBuf,
              mimetype: 'video/mp4',
              fileName: `${safeTitle}.mp4`,
              caption,
            },
        { quoted: msg }
      )

      msg.react('✅').catch(() => {})
    } catch (err) {
      console.error('[PLAY2 ERROR]', err)
      msg.react('❌').catch(() => {})
      return msg.reply(`❌ No se pudo descargar el video:\n> ${err.message}`)
    }
  },
}
