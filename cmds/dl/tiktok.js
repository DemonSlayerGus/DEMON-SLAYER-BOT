import { downloadTikTok, searchTikTok, fetchMediaBuffer } from '../../lib/delirius.js'

export default {
  command: ['tiktok', 'tt', 'ttdl'],
  category: 'downloader',
  desc: 'Descarga videos, fotos o audio de TikTok ultra rápido',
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
    const urlMatch = cleanArgs.join(' ').match(/(?:https?:\/\/)?(?:www\.|vm\.|vt\.|m\.)?tiktok\.com\/[^\s]+/i)
    const rawUrl = urlMatch ? (urlMatch[0].startsWith('http') ? urlMatch[0] : `https://${urlMatch[0]}`) : null

    msg.react('⏳').catch(() => {})

    try {
      const data = rawUrl
        ? await downloadTikTok(rawUrl)
        : await searchTikTok(cleanArgs.join(' ').trim())

      const title = String(data.title || 'Video de TikTok').slice(0, 140)
      const caption =
`╭━━〔 ⚡ *GOJO TIKTOK* ⚡ 〕━━╮
┃ ✦ *Título:* ${title}
┃ ◈ *Autor:* ${data.author || 'TikTok'}
┃ ◈ *Likes:* ${Number(data.likes || 0).toLocaleString()}
┃ ◈ *Vistas:* ${Number(data.views || 0).toLocaleString()}
╰━━━━━━━━━━━━━━━━━━━━━━╯`

      // Modo audio (--mp3)
      if (isMp3) {
        const audioUrl = data.audioUrl || data.videoUrl
        if (!audioUrl) throw new Error('No se encontró audio en este TikTok.')
        const audioBuf = await fetchMediaBuffer(audioUrl, { timeout: 25_000 })
        await sock.sendMessage(
          msg.chat,
          {
            audio: audioBuf,
            mimetype: 'audio/mpeg',
            fileName: `${title.replace(/[\\/:*?"<>|]/g, '').slice(0, 50) || 'tiktok'}.mp3`,
          },
          { quoted: msg }
        )
        msg.react('✅').catch(() => {})
        return
      }

      // Carrusel de fotos
      if (Array.isArray(data.images) && data.images.length) {
        for (let i = 0; i < data.images.length; i++) {
          const imgBuf = await fetchMediaBuffer(data.images[i], { timeout: 20_000 }).catch(() => null)
          await sock.sendMessage(
            msg.chat,
            {
              image: imgBuf || { url: data.images[i] },
              caption: i === 0 ? caption : '',
            },
            { quoted: msg }
          )
        }
        msg.react('✅').catch(() => {})
        return
      }

      // Video MP4 descargado a Buffer para envío 100% seguro y rápido
      if (!data.videoUrl) throw new Error('No se pudo obtener el video.')
      const videoBuf = await fetchMediaBuffer(data.videoUrl, { timeout: 30_000 })

      await sock.sendMessage(
        msg.chat,
        {
          video: videoBuf,
          mimetype: 'video/mp4',
          caption,
        },
        { quoted: msg }
      )
      msg.react('✅').catch(() => {})
    } catch (e) {
      console.error('[TIKTOK ERROR]', e)
      msg.react('❌').catch(() => {})
      return msg.reply(`❌ Error en TikTok:\n> ${e.message}`)
    }
  },
}
