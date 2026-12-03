import db from "#db"
import fs from 'fs'
import { exec } from 'child_process'
import { promisify } from 'util'
import exif from '../../lib/exif.js'

const { writeExif } = exif
const execAsync = promisify(exec)

function safeUnlink(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath)
  } catch {}
}

export default {
  command: ['saudio', 'ss', 's2', 'audiosticker'],
  category: 'stickers',
  desc: 'Convierte un video en sticker animado + nota de voz, o un audio en sticker animado de ondas.',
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
`╭─『 ⚡ *AUDIO STICKER* ⚡ 』─╮
│
│ 🎬 Responde a un *video* (máx 15s) para
│    crear el *sticker animado + audio*.
│ 🎵 O responde a un *audio / nota de voz*
│    para convertirlo en sticker de ondas.
│
│ 📌 *Uso:*
│ ${prefix + command} [Pack | Autor]
│
│ 📌 *Alias:*
│ saudio │ ss │ s2 │ audiosticker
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

      // 1. VIDEO -> Sticker animado (máx 10s) + Audio extraído (nota de voz)
      if (/video/.test(mime)) {
        const seconds = (quoted.msg || quoted).seconds || 0
        if (seconds > 15) {
          await msg.react('❌')
          return msg.reply('❗ El video no puede durar más de *15 segundos*.')
        }

        const buffer = await quoted.download()
        const inputFile = `${tmpDir}/saudio-in-${stamp}.mp4`
        const webpFile = `${tmpDir}/saudio-out-${stamp}.webp`
        const audioFile = `${tmpDir}/saudio-aud-${stamp}.mp3`
        tempFiles.push(inputFile, webpFile, audioFile)

        fs.writeFileSync(inputFile, buffer)

        // Crear sticker animado WebP
        const stickerCmd = `ffmpeg -y -i "${inputFile}" -vcodec libwebp -vf "scale=512:512:flags=lanczos:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,fps=15" -loop 0 -ss 00:00:00 -t 00:00:10 -preset default -an -vsync 0 "${webpFile}"`
        await execAsync(stickerCmd)

        const media = { mimetype: 'image/webp', data: fs.readFileSync(webpFile) }
        const metadata = { packname: pack, author: author, categories: ['⚡'] }
        const stickerPath = await writeExif(media, metadata)
        tempFiles.push(stickerPath)

        // Extraer audio del video
        let hasAudio = false
        try {
          const audioCmd = `ffmpeg -y -i "${inputFile}" -vn -t 00:00:15 -acodec libmp3lame -q:a 2 "${audioFile}"`
          await execAsync(audioCmd)
          if (fs.existsSync(audioFile) && fs.statSync(audioFile).size > 0) {
            hasAudio = true
          }
        } catch {
          hasAudio = false
        }

        const sentSticker = await sock.sendMessage(
          msg.chat,
          { sticker: { url: stickerPath } },
          { quoted: msg }
        )

        if (hasAudio) {
          await sock.sendMessage(
            msg.chat,
            {
              audio: fs.readFileSync(audioFile),
              mimetype: 'audio/mpeg',
              ptt: true
            },
            { quoted: sentSticker || msg }
          )
        } else {
          await msg.reply('⚠️ Se creó el sticker, pero este video no tenía pista de audio.')
        }

        await msg.react('✅')
        return
      }

      // 2. AUDIO / NOTA DE VOZ -> Sticker animado de ondas estilo Gojo
      if (/audio/.test(mime)) {
        const buffer = await quoted.download()
        const inputFile = `${tmpDir}/saudio-audin-${stamp}.ogg`
        const webpFile = `${tmpDir}/saudio-wave-${stamp}.webp`
        tempFiles.push(inputFile, webpFile)

        fs.writeFileSync(inputFile, buffer)

        const waveCmd = `ffmpeg -y -i "${inputFile}" -t 00:00:10 -filter_complex "[0:a]showwaves=s=512x512:mode=cline:rate=15:colors=0x00D4FF|0x8B5CF6,format=rgba[v]" -map "[v]" -vcodec libwebp -loop 0 -preset default -an -vsync 0 "${webpFile}"`
        await execAsync(waveCmd)

        const media = { mimetype: 'image/webp', data: fs.readFileSync(webpFile) }
        const metadata = { packname: pack, author: author, categories: ['🎵'] }
        const stickerPath = await writeExif(media, metadata)
        tempFiles.push(stickerPath)

        await sock.sendMessage(
          msg.chat,
          { sticker: { url: stickerPath } },
          { quoted: msg }
        )

        await msg.react('✅')
      }
    } catch (e) {
      console.error('[SAUDIO ERROR]', e)
      await msg.react('❌')
      return msg.reply(`❌ Error al crear el audio sticker.\n\n📄 ${e.message}\n\nAsegúrate de tener *ffmpeg* instalado.`)
    } finally {
      for (const f of tempFiles) safeUnlink(f)
    }
  }
}
