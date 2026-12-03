import { searchYouTube, downloadYouTubeVideo } from '../../lib/delirius.js'

export default {
  command: ['play2', 'playvideo', 'video', 'mp4'],
  category: 'downloader',
  desc: 'Busca y descarga videos MP4 de YouTube con Delirius API',
  run: async ({ msg, sock, args, command, usedPrefix: prefix }) => {
    try {
      if (!args[0]) {
        return msg.reply(
`╭━━〔 🎬 *GOJO VIDEO* ⚡ 〕━━╮
┃ ✦ Escribe el nombre o link del video.
┃ ◈ *Ejemplo:* ${prefix + command} Gojo vs Sukuna
╰━━━━━━━━━━━━━━━━━━━━━━╯`
        )
      }

      const query = args.join(' ').trim()
      msg.react('🎬').catch(() => {})

      const video = await searchYouTube(query)
      if (!video) {
        msg.react('❌').catch(() => {})
        return msg.reply('⚡ No encontré resultados para tu búsqueda.')
      }

      const caption =
`╭━━〔 🎬 *GOJO VIDEO* ⚡ 〕━━╮
┃ ✦ *Título:* ${video.title}
┃ ◈ *Canal:* ${video.author}
┃ ◈ *Duración:* ${video.duration}
┃ ◈ *Vistas:* ${Number(video.views || 0).toLocaleString()}
┃ ╰▸ _Descargando video MP4..._ 🎥
╰━━━━━━━━━━━━━━━━━━━━━━╯`

      const cardPromise = video.image
        ? sock.sendMessage(msg.chat, { image: { url: video.image }, caption }, { quoted: msg }).catch(() => {})
        : sock.sendMessage(msg.chat, { text: caption }, { quoted: msg }).catch(() => {})

      const [dl] = await Promise.all([
        downloadYouTubeVideo(video.url, '360p'),
        cardPromise,
      ])

      await sock.sendMessage(
        msg.chat,
        {
          video: { url: dl.download },
          mimetype: 'video/mp4',
          fileName: `${(dl.title || video.title).replace(/[\\/:*?"<>|]/g, '').slice(0, 60)}.mp4`,
          caption: `⚡ *${dl.title || video.title}*\n> Calidad: ${dl.quality || '360p'} • GOJO BOT 2.00`,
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
