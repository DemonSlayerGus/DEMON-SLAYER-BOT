import db from "#db"
import fs from 'fs'
import exif from '../../lib/exif.js'
import {
  probeMediaInfo,
  encodeAnimatedStickerWebp,
  encodeWaveformStickerWebp,
  encodeStickerOpusAudio,
  sendNativeSoundSticker,
} from '../../lib/soundsticker.js'

const { writeExif } = exif
const MAX_SECONDS = 10

function safeUnlink(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath)
  } catch {}
}

export default {
  command: ['saudio', 'sa', 'ss', 's2', 'audiosticker'],
  category: 'stickers',
  desc: 'Convierte un video o audio en un sticker nativo de WhatsApp con sonido.',
  run: async ({ msg, sock, args, command, usedPrefix: prefix }) => {
    const tmpDir = './lib/system/tmp'
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true })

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

      const user = await db.getUser(msg.sender)
      const name = user.name || msg.pushName || 'Usuario'
      const texto1 = user.metadatos || 'GOJO BOT 2.00'
      const texto2 = user.metadatos2 || `@${name}`

      const marca = args.join(' ').trim().split('|').map(part => part.trim())
      const pack = marca[0] || texto1
      const author = marca[1] || texto2

      await msg.react('⏳')

      const rawBuffer = await quoted.download()
      if (!Buffer.isBuffer(rawBuffer) || !rawBuffer.length) {
        throw new Error('No se pudo descargar el archivo multimedia.')
      }

      const isVideo = /video/.test(mime)
      const inputFile = `${tmpDir}/sa-in-${stamp}.${isVideo ? 'mp4' : 'ogg'}`
      const webpFile = `${tmpDir}/sa-webp-${stamp}.webp`
      const opusFile = `${tmpDir}/sa-opus-${stamp}.ogg`
      tempFiles.push(inputFile, webpFile, opusFile)

      fs.writeFileSync(inputFile, rawBuffer)

      const fallbackSec = (quoted.msg || quoted).seconds || MAX_SECONDS
      const info = await probeMediaInfo(inputFile, fallbackSec)
      const duration = Math.max(1, Math.min(info.duration || MAX_SECONDS, MAX_SECONDS))

      // 1. Generar WebP animado 512x512 (<= 495 KB)
      let stickerBuffer = isVideo
        ? await encodeAnimatedStickerWebp(inputFile, webpFile, duration)
        : await encodeWaveformStickerWebp(inputFile, webpFile, duration)

      // Inyectar metadatos EXIF (pack / autor) sin exceder los 500 KB
      try {
        const exifPath = await writeExif(
          { mimetype: 'image/webp', data: stickerBuffer },
          { packname: pack, author: author, categories: ['🔊'] }
        )
        tempFiles.push(exifPath)
        const withExif = fs.readFileSync(exifPath)
        if (withExif.length > 0 && withExif.length <= 500 * 1024) {
          stickerBuffer = withExif
        }
      } catch {}

      // Si el video no tiene pista de audio, enviar sticker animado normal
      if (isVideo && !info.hasAudio) {
        await sock.sendMessage(msg.chat, { sticker: stickerBuffer }, { quoted: msg })
        await msg.react('✅')
        return
      }

      // 2. Generar audio Ogg/Opus mono 32 kbps (48 kHz)
      const audioBuffer = await encodeStickerOpusAudio(inputFile, opusFile, duration)

      // 3. Enviar UN SOLO sticker nativo de WhatsApp con el audio embebido
      await sendNativeSoundSticker(sock, msg.chat, stickerBuffer, audioBuffer, {
        quoted: msg,
        isAnimated: true,
        seconds: duration,
      })

      await msg.react('✅')
    } catch (e) {
      console.error('[SAUDIO ERROR]', e)
      await msg.react('❌')
      return msg.reply(`❌ Error al crear el sticker con audio.\n\n📄 ${e.message}\n\nAsegúrate de tener *ffmpeg* instalado (con soporte *libwebp* y *libopus*).`)
    } finally {
      for (const f of tempFiles) safeUnlink(f)
    }
  }
}
