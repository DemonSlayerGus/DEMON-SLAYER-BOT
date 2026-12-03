import { searchYouTube, downloadYouTubeAudio } from '../../lib/delirius.js'

export default {
  command: ['play', 'mp3', 'ytmp3', 'ytaudio', 'playaudio'],
  category: 'downloader',
  desc: 'Busca y descarga música en MP3 de YouTube con Delirius API',
  run: async ({ msg, sock, args, command, usedPrefix: prefix }) => {
    try {
      if (!args[0]) {
        return msg.reply(
`╭━━〔 🎧 *GOJO PLAY* ⚡ 〕━━╮
┃ ✦ Escribe el nombre o link de la canción.
┃ ◈ *Ejemplo:* ${prefix + command} Believer
╰━━━━━━━━━━━━━━━━━━━━━━╯`
        )
      }

      const query = args.join(' ').trim()
      msg.react('🎧').catch(() => {})

      const video = await searchYouTube(query)
      if (!video) {
        msg.react('❌').catch(() => {})
        return msg.reply('⚡ No encontré resultados para tu búsqueda.')
      }

      const caption =
`╭━━〔 🎧 *GOJO PLAY* ⚡ 〕━━╮
┃ ✦ *Título:* ${video.title}
┃ ◈ *Canal:* ${video.author}
┃ ◈ *Duración:* ${video.duration}
┃ ◈ *Vistas:* ${Number(video.views || 0).toLocaleString()}
┃ ╰▸ _Descargando audio MP3..._ 🎶
╰━━━━━━━━━━━━━━━━━━━━━━╯`

      // Enviar tarjeta informativa mientras descarga en paralelo
      const cardPromise = video.image
        ? sock.sendMessage(msg.chat, { image: { url: video.image }, caption }, { quoted: msg }).catch(() => {})
        : sock.sendMessage(msg.chat, { text: caption }, { quoted: msg }).catch(() => {})

      const [dl] = await Promise.all([
        downloadYouTubeAudio(video.url, query),
        cardPromise,
      ])

      await sock.sendMessage(
        msg.chat,
        {
          audio: { url: dl.download },
          mimetype: 'audio/mpeg',
          fileName: `${(dl.title || video.title).replace(/[\\/:*?"<>|]/g, '').slice(0, 60)}.mp3`,
        },
        { quoted: msg }
      )

      msg.react('✅').catch(() => {})
    } catch (err) {
      console.error('[PLAY ERROR]', err)
      msg.react('❌').catch(() => {})
      return msg.reply(`❌ No se pudo descargar el audio:\n> ${err.message}`)
    }
  },
}
