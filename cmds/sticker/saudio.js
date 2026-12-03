import db from "#db"
import fs from 'fs'
import fsp from 'fs/promises'
import {
  probeMediaInfo,
  injectWebpExifInMemory,
  encodeAnimatedStickerWebp,
  encodeWaveformStickerWebp,
  encodeStickerOpusAudio,
  sendNativeSoundSticker,
} from '../../lib/soundsticker.js'

const MAX_SECONDS = 10
const TMP_DIR = './lib/system/tmp'

export default {
  command: ['saudio', 'sa', 'ss', 's2', 'audiosticker'],
  category: 'stickers',
  desc: 'Convierte un video o audio en un sticker nativo de WhatsApp con sonido.',
  run: async ({ msg, sock, args, command, usedPrefix: prefix }) => {
    if (!fs.existsSync(TMP_DIR)) fs.mkdirSync(TMP_DIR, { recursive: true })

    const stamp = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const tempFiles = []

    try {
      const quoted = msg.quoted ? msg.quoted : msg
      const mime = (quoted.msg || quoted).mimetype || ''

      if (!/video|audio/.test(mime)) {
        return msg.reply(
`╭─『 ⚡ *STICKER CON AUDIO* ⚡ 』─╮
│
│ 🎬 Envía o responde a un *video* con
│    *${prefix + command}* para crear un
│    *sticker nativo con sonido* 🔊
│    (si dura más de 10s, se recorta a 10s).
│
│ 🎵 También puedes responder a un *audio*
│    para hacerlo sticker animado con sonido.
│
│ 📌 *Uso opcional con pack:*
│ ${prefix + command} Mi Pack | Mi Nombre
│
│ 📌 *Alias:*
│ saudio │ sa │ ss │ s2 │ audiosticker
╰───────────────────────────`
        )
      }

      // Reacción no bloqueante mientras descarga y consulta DB en paralelo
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
      const inputFile = `${TMP_DIR}/sa-in-${stamp}.${isVideo ? 'mp4' : 'ogg'}`
      const webpFile = `${TMP_DIR}/sa-webp-${stamp}.webp`
      const opusFile = `${TMP_DIR}/sa-opus-${stamp}.ogg`
      tempFiles.push(inputFile, webpFile, opusFile)

      await fsp.writeFile(inputFile, rawBuffer)

      const fallbackSec = (quoted.msg || quoted).seconds || MAX_SECONDS
      const info = await probeMediaInfo(inputFile, fallbackSec)
      const duration = Math.max(1, Math.min(info.duration || MAX_SECONDS, MAX_SECONDS))

      // Video sin pista de audio -> sticker animado normal
      if (isVideo && !info.hasAudio) {
        let stickerBuffer = await encodeAnimatedStickerWebp(inputFile, webpFile, duration)
        stickerBuffer = await injectWebpExifInMemory(stickerBuffer, { packname: pack, author, categories: ['⚡'] })
        await sock.sendMessage(msg.chat, { sticker: stickerBuffer }, { quoted: msg })
        msg.react('✅').catch(() => {})
        return
      }

      // 1 & 2. Codificar WebP animado Y audio Ogg/Opus EN PARALELO
      const [rawStickerBuffer, audioBuffer] = await Promise.all([
        isVideo
          ? encodeAnimatedStickerWebp(inputFile, webpFile, duration)
          : encodeWaveformStickerWebp(inputFile, webpFile, duration),
        encodeStickerOpusAudio(inputFile, opusFile, duration),
      ])

      // Inyectar EXIF en RAM (sin disco extra)
      const stickerBuffer = await injectWebpExifInMemory(rawStickerBuffer, {
        packname: pack,
        author,
        categories: ['🔊'],
      })

      // 3. Subir en paralelo y enviar UN SOLO sticker nativo con audio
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
      // Limpieza asíncrona sin bloquear la respuesta
      for (const f of tempFiles) {
        fsp.unlink(f).catch(() => {})
      }
    }
  }
}
