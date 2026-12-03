import {
  searchYouTube,
  getYouTubeAudioBuffer,
  prewarmYouTube,
} from '../../lib/delirius.js'

const DIRECT_AUDIO_CMDS = new Set(['mp3', 'ytmp3', 'ytaudio', 'playaudio', 'mp3doc'])

export default {
  command: ['play', 'mp3', 'ytmp3', 'ytaudio', 'playaudio', 'mp3doc'],
  category: 'downloader',
  desc: 'Busca música en YouTube con botones interactivos rápidos (MP3 / MP4 / Doc)',
  run: async ({ msg, sock, args, command, usedPrefix: prefix }) => {
    const cmd = String(command || '').toLowerCase()
    const p = prefix ?? ''
    const displayP = p || '.'

    try {
      if (!args[0]) {
        return msg.reply(
`╭━━〔 🎧 *GOJO PLAY* ⚡ 〕━━╮
┃ ✦ Escribe el nombre o link de la canción.
┃ ◈ *Botones:* ${displayP}play Believer
┃ ◈ *Directo:* ${displayP}mp3 Believer
╰━━━━━━━━━━━━━━━━━━━━━━╯`
        )
      }

      const query = args.join(' ').trim()

      // ── MODO DIRECTO (.mp3 / .ytmp3 / .mp3doc o al tocar botón de audio) ──
      if (DIRECT_AUDIO_CMDS.has(cmd)) {
        const asDoc = cmd === 'mp3doc'
        msg.react(asDoc ? '📄' : '🎧').catch(() => {})

        // Si ya viene un enlace directo (ej. desde el botón), arrancar descarga YA sin esperar búsqueda
        const ytMatch = query.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/|v\/))([a-zA-Z0-9_-]{11})/)
        let ytUrl = ytMatch ? `https://youtu.be/${ytMatch[1]}` : null
        let videoTitle = null

        if (!ytUrl) {
          const video = await searchYouTube(query)
          if (!video) {
            msg.react('❌').catch(() => {})
            return msg.reply('⚡ No encontré resultados para tu búsqueda.')
          }
          ytUrl = video.url
          videoTitle = video.title
        }

        // Usa el buffer precalentado en RAM si el usuario vino desde el botón -> ¡entrega instantánea!
        const result = await getYouTubeAudioBuffer(ytUrl)
        const safeTitle = (result.title || videoTitle || 'audio')
          .replace(/[\\/:*?"<>|]/g, '')
          .slice(0, 65) || 'audio'

        await sock.sendMessage(
          msg.chat,
          asDoc
            ? {
                document: result.buffer,
                mimetype: 'audio/mpeg',
                fileName: `${safeTitle}.mp3`,
                caption: `🎧 *${result.title || videoTitle || safeTitle}*\n> Calidad: ${result.quality || '320kbps'} • GOJO BOT 2.00`,
              }
            : {
                audio: result.buffer,
                mimetype: 'audio/mpeg',
                fileName: `${safeTitle}.mp3`,
              },
          { quoted: msg }
        )

        msg.react('✅').catch(() => {})
        return
      }

      // ── MODO BOTONES INTERACTIVOS (.play) ──
      msg.react('🔎').catch(() => {})

      const video = await searchYouTube(query)
      if (!video) {
        msg.react('❌').catch(() => {})
        return msg.reply('⚡ No encontré resultados para tu búsqueda.')
      }

      // Normalizar URL corta para mantener el ID del botón compacto y limpio
      const idMatch = String(video.url).match(/(?:youtu\.be\/|v=|shorts\/|embed\/)([a-zA-Z0-9_-]{11})/)
      const shortUrl = idMatch ? `https://youtu.be/${idMatch[1]}` : video.url

      // ⚡ PRECALENTAR EN SEGUNDO PLANO: mientras ves los botones, el MP3 y el enlace MP4 ya se cargan
      prewarmYouTube(shortUrl)

      const bodyText =
`╭━━〔 🎧 *GOJO PLAY* ⚡ 〕━━╮
┃ ✦ *Título:* ${video.title}
┃ ◈ *Canal:* ${video.author}
${video.duration ? `┃ ◈ *Duración:* ${video.duration}\n` : ''}${video.views ? `┃ ◈ *Vistas:* ${Number(video.views).toLocaleString()}\n` : ''}┃ ◈ *Link:* ${shortUrl}
╰━━━━━━━━━━━━━━━━━━━━━━╯
> _Toca un botón para descargar al instante_ ⚡`

      const buttons = [
        {
          name: 'quick_reply',
          buttonParamsJson: JSON.stringify({
            display_text: '🎧 Audio MP3',
            id: `${p}mp3 ${shortUrl}`,
          }),
        },
        {
          name: 'quick_reply',
          buttonParamsJson: JSON.stringify({
            display_text: '🎬 Video MP4',
            id: `${p}play2 ${shortUrl}`,
          }),
        },
        {
          name: 'quick_reply',
          buttonParamsJson: JSON.stringify({
            display_text: '📄 Audio Doc',
            id: `${p}mp3doc ${shortUrl}`,
          }),
        },
      ]

      try {
        await sock.sendMessage(
          msg.chat,
          {
            interactiveMessage: {
              header: '⚡ GOJO PLAYER',
              title: bodyText,
              footer: 'GOJO BOT 2.00 • Descarga Turbo',
              ...(video.image ? { image: { url: video.image } } : {}),
              buttons,
            },
          },
          { quoted: msg }
        )
        msg.react('⚡').catch(() => {})
      } catch (btnErr) {
        // Respaldo automático si algún cliente rechaza el mensaje interactivo: manda el MP3 directo
        console.error('[PLAY BUTTON FALLBACK]', btnErr?.message || btnErr)
        if (video.image) {
          sock.sendMessage(msg.chat, { image: { url: video.image }, caption: bodyText }, { quoted: msg }).catch(() => {})
        }
        const result = await getYouTubeAudioBuffer(shortUrl)
        const safeTitle = (result.title || video.title).replace(/[\\/:*?"<>|]/g, '').slice(0, 65) || 'audio'
        await sock.sendMessage(
          msg.chat,
          { audio: result.buffer, mimetype: 'audio/mpeg', fileName: `${safeTitle}.mp3` },
          { quoted: msg }
        )
        msg.react('✅').catch(() => {})
      }
    } catch (err) {
      console.error('[PLAY ERROR]', err)
      msg.react('❌').catch(() => {})
      return msg.reply(`❌ No se pudo procesar tu solicitud:\n> ${err.message}`)
    }
  },
}
