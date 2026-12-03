import db from "#db"
import fsp from 'fs/promises'
import {
  getFastTmpDir,
  probeDuration,
  injectWebpExifInMemory,
  encodeAnimatedStickerWebp,
  encodeWaveformStickerWebp,
  encodeStickerOpusAudio,
  sendNativeSoundSticker,
} from '../../lib/soundsticker.js'

const MAX_SECONDS = 10

export default {
  command: ['saudio', 'sa', 'ss', 's2', 'audiosticker'],
  category: 'stickers',
  desc: 'Convierte un video o audio en un sticker nativo de WhatsApp con sonido.',
  run: async ({ msg, sock, args, command, usedPrefix: prefix }) => {
    const tmpDir = getFastTmpDir()
    const stamp = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const tempFiles = []

    try {
      const quoted = msg.quoted ? msg.quoted : msg
      const mime = (quoted.msg || quoted).mimetype || ''

      if (!/video|audio/.test(mime)) {
        return msg.reply(
`╭━━━〔 ⚡ *STICKER CON AUDIO* ⚡ 〕━━━╮
┃
┃ ✦ Envía o responde a un *video* con
┃   *${prefix + command}* para crear un
┃   *sticker nativo con sonido* 🔊
┃   _(si dura más de 10s, se recorta a 10s)_
┃
┃ ✦ También puedes responder a un *audio*
┃   para hacerlo sticker animado con sonido.
┃
┃ ◈ *Uso opcional:* ${prefix + command} Pack | Autor
┃ ◈ *Alias:* saudio │ sa │ ss │ s2 │ audiosticker
╰━━━━━━━━━━━━━━━━━━━━━━━━━━━╯`
        )
      }

      // Reacción no bloqueante mientras descarga + consulta DB en paralelo
      msg.react('⏳').catch(() => {})

      const [rawBuffer, user] = await Promise.all([
        quoted.download(),
        db.getUser(msg.sender),
      ])

      if (!Buffer.isBuffer(rawBuffer) || !rawBuffer.length) {
        throw new Error('No se pudo descargar el archivo multimedia.')
      }

      const name = user?.name || msg.pushName || 'Usuario'
      const texto1 = user?.metadatos || 'GOJO BOT 2.00'
      const texto2 = user?.metadatos2 || `@${name}`

      const marca = args.join(' ').trim().split('|').map(part => part.trim())
      const pack = marca[0] || texto1
      const author = marca[1] || texto2

      const isVideo = /video/.test(mime)
      const inputFile = `${tmpDir}/sa-in-${stamp}.${isVideo ? 'mp4' : 'ogg'}`
      const webpFile = `${tmpDir}/sa-webp-${stamp}.webp`
      const opusFile = `${tmpDir}/sa-opus-${stamp}.ogg`
      tempFiles.push(inputFile, webpFile, opusFile)

      await fsp.writeFile(inputFile, rawBuffer)

      // Si WhatsApp ya nos dio los segundos, saltamos ffprobe por completo para ahorrar tiempo
      const metaSeconds = Number((quoted.msg || quoted).seconds || 0)
      const rawDuration = metaSeconds > 0 ? metaSeconds : await probeDuration(inputFile, MAX_SECONDS)
      const duration = Math.max(1, Math.min(rawDuration, MAX_SECONDS))

      // Codificar WebP animado Y audio Ogg/Opus EN PARALELO desde el segundo 0
      const [rawStickerBuffer, audioBuffer] = await Promise.all([
        isVideo
          ? encodeAnimatedStickerWebp(inputFile, webpFile, duration)
          : encodeWaveformStickerWebp(inputFile, webpFile, duration),
        encodeStickerOpusAudio(inputFile, opusFile, duration),
      ])

      // Inyectar EXIF en RAM (sin disco)
      const stickerBuffer = await injectWebpExifInMemory(rawStickerBuffer, {
        packname: pack,
        author,
        categories: ['🔊'],
      })

      // Si el video no tenía pista de audio, enviar sticker animado normal
      if (!audioBuffer) {
        await sock.sendMessage(msg.chat, { sticker: stickerBuffer }, { quoted: msg })
        msg.react('✅').catch(() => {})
        return
      }

      // Subir en paralelo y enviar UN SOLO sticker nativo con audio
      await sendNativeSoundSticker(sock, msg.chat, stickerBuffer, audioBuffer, {
        quoted: msg,
        isAnimated: true,
        seconds: duration,
      })

      msg.react('✅').catch(() => {})
    } catch (e) {
      console.error('[SAUDIO ERROR]', e)
      msg.react('❌').catch(() => {})
      return msg.reply(`❌ Error al crear el sticker con audio.\n\n📄 ${e.message}\n\nAsegúrate de tener *ffmpeg* instalado (con soporte *libwebp* y *libopus*).`)
    } finally {
      for (const f of tempFiles) {
        fsp.unlink(f).catch(() => {})
      }
    }
  }
}
