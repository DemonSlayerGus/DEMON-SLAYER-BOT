import { searchYouTube, downloadYouTubeAudio, fetchMediaBuffer } from '../../lib/delirius.js'

export default {
  command: ['play', 'mp3', 'ytmp3', 'ytaudio', 'playaudio'],
  category: 'downloader',
  desc: 'Busca y descarga música en MP3 de YouTube ultra rápido',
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
${video.duration ? `┃ ◈ *Duración:* ${video.duration}\n` : ''}${video.views ? `┃ ◈ *Vistas:* ${Number(video.views).toLocaleString()}\n` : ''}┃ ╰▸ _Enviando audio MP3..._ 🎶
╰━━━━━━━━━━━━━━━━━━━━━━╯`

      // Enviar tarjeta en segundo plano SIN frenar la descarga ni el envío del MP3
      if (video.image) {
        sock.sendMessage(msg.chat, { image: { url: video.image }, caption }, { quoted: msg }).catch(() => {})
      } else {
        sock.sendMessage(msg.chat, { text: caption }, { quoted: msg }).catch(() => {})
      }

      const dl = await downloadYouTubeAudio(video.url)
      const audioBuf = await fetchMediaBuffer(dl.download, { timeout: 45_000 })

      const safeTitle = (dl.title || video.title).replace(/[\\/:*?"<>|]/g, '').slice(0, 65) || 'audio'
      await sock.sendMessage(
        msg.chat,
        {
          audio: audioBuf,
          mimetype: 'audio/mpeg',
          fileName: `${safeTitle}.mp3`,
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
