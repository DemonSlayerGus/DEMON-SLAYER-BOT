import { downloadTikTok, searchTikTok } from '../../lib/delirius.js'

export default {
  command: ['tiktok', 'tt', 'ttdl'],
  category: 'downloader',
  desc: 'Descarga videos, fotos o audio de TikTok con Delirius API',
  run: async ({ msg, sock, args, command, usedPrefix: prefix }) => {
    if (!args.length) {
      return msg.reply(
`╭━━〔 ⚡ *GOJO TIKTOK* ⚡ 〕━━╮
┃ ✦ Envía un link o búsqueda de TikTok.
┃ ◈ *Video:* ${prefix + command} <link>
┃ ◈ *Audio:* ${prefix + command} --mp3 <link>
┃ ◈ *Buscar:* ${prefix + command} gojo edit
╰━━━━━━━━━━━━━━━━━━━━━━╯`
      )
    }

    const isMp3 = args.includes('--mp3') || args.includes('-mp3')
    const cleanArgs = args.filter(a => a !== '--mp3' && a !== '-mp3')
    const url = cleanArgs.find(arg => /tiktok\.com/i.test(arg))

    msg.react('⏳').catch(() => {})

    try {
      if (url) {
        const data = await downloadTikTok(url)
        const mediaList = Array.isArray(data.meta?.media) ? data.meta.media : []
        const firstMedia = mediaList[0] || {}
        const authorName = data.author?.nickname || data.author?.username || 'TikTok'
        const title = data.title && data.title !== 'No description found!' ? data.title : 'Video de TikTok'

        const caption =
`╭━━〔 ⚡ *GOJO TIKTOK* ⚡ 〕━━╮
┃ ✦ *Título:* ${title}
┃ ◈ *Autor:* ${authorName}
┃ ◈ *Likes:* ${data.like || 0}
┃ ◈ *Comentarios:* ${data.comment || 0}
┃ ◈ *Compartidos:* ${data.share || 0}
╰━━━━━━━━━━━━━━━━━━━━━━╯`

        if (isMp3) {
          const audioUrl = data.music?.play || data.music?.url || firstMedia.org || firstMedia.hd
          if (!audioUrl) throw new Error('No se encontró el audio de este TikTok.')
          await sock.sendMessage(
            msg.chat,
            {
              audio: { url: audioUrl },
              mimetype: 'audio/mpeg',
              fileName: `${title.slice(0, 50)}.mp3`,
            },
            { quoted: msg }
          )
          msg.react('✅').catch(() => {})
          return
        }

        // Carrusel de imágenes
        if (firstMedia.type === 'image' && Array.isArray(firstMedia.images) && firstMedia.images.length) {
          for (let i = 0; i < firstMedia.images.length; i++) {
            await sock.sendMessage(
              msg.chat,
              { image: { url: firstMedia.images[i] }, caption: i === 0 ? caption : '' },
              { quoted: msg }
            )
          }
          msg.react('✅').catch(() => {})
          return
        }

        const videoUrl = firstMedia.hd || firstMedia.org || firstMedia.wm || data.hd || data.org || data.play
        if (!videoUrl) throw new Error('No se pudo obtener el enlace del video.')

        await sock.sendMessage(
          msg.chat,
          { video: { url: videoUrl }, caption, mimetype: 'video/mp4' },
          { quoted: msg }
        )
        msg.react('✅').catch(() => {})
        return
      }

      // Búsqueda por texto
      const query = cleanArgs.join(' ').trim()
      const results = await searchTikTok(query)
      if (!results.length) {
        msg.react('❌').catch(() => {})
        return msg.reply(`⚡ No encontré resultados en TikTok para: *${query}*`)
      }

      const item = results[0]
      const videoUrl = item.hd || item.org || item.wm || item.play || item.url
      const caption =
`╭━━〔 ⚡ *GOJO TIKTOK* ⚡ 〕━━╮
┃ ✦ *Título:* ${item.title || query}
┃ ◈ *Autor:* ${item.author?.nickname || item.author?.username || 'TikTok'}
┃ ◈ *Likes:* ${item.like || item.digg_count || 0}
┃ ◈ *Vistas:* ${item.play_count || item.repro || 0}
╰━━━━━━━━━━━━━━━━━━━━━━╯`

      if (isMp3 && (item.music?.play || item.music)) {
        const audioUrl = typeof item.music === 'string' ? item.music : item.music.play
        await sock.sendMessage(
          msg.chat,
          { audio: { url: audioUrl }, mimetype: 'audio/mpeg', fileName: `${(item.title || query).slice(0, 50)}.mp3` },
          { quoted: msg }
        )
      } else if (videoUrl) {
        await sock.sendMessage(
          msg.chat,
          { video: { url: videoUrl }, caption, mimetype: 'video/mp4' },
          { quoted: msg }
        )
      } else {
        throw new Error('El resultado no contiene un video descargable.')
      }

      msg.react('✅').catch(() => {})
    } catch (e) {
      console.error('[TIKTOK ERROR]', e)
      msg.react('❌').catch(() => {})
      return msg.reply(`❌ Error en TikTok:\n> ${e.message}`)
    }
  },
}
