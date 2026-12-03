import fs from 'fs'
import fsp from 'fs/promises'
import { execFile } from 'child_process'
import { promisify } from 'util'
import webp from 'node-webpmux'
import {
  proto,
  prepareWAMessageMedia,
  generateWAMessageFromContent,
} from '@whiskeysockets/baileys'

const execFileAsync = promisify(execFile)

// Referencias en global para que recargar módulos (.fix) nunca parche doble proto.Message.encode
global.__gojoSoundStickerMap = global.__gojoSoundStickerMap || new Map()

const MAX_STICKER_BYTES = 495 * 1024

// Usar RAM disk (/dev/shm) en Linux si existe y tiene permisos de escritura -> E/S instantánea
export function getFastTmpDir() {
  try {
    if (fs.existsSync('/dev/shm')) {
      const shmDir = '/dev/shm/gojo-saudio'
      if (!fs.existsSync(shmDir)) fs.mkdirSync(shmDir, { recursive: true })
      fs.accessSync(shmDir, fs.constants.W_OK)
      return shmDir
    }
  } catch {}
  const fallback = './lib/system/tmp'
  if (!fs.existsSync(fallback)) fs.mkdirSync(fallback, { recursive: true })
  return fallback
}

function toBuffer(value) {
  return Buffer.isBuffer(value) ? value : Buffer.from(value || [])
}

function varint(value) {
  let n = Number(value)
  const out = []
  while (n > 127) {
    out.push((n & 0x7f) | 0x80)
    n = Math.floor(n / 128)
  }
  out.push(n)
  return Buffer.from(out)
}

function ldField(fieldNumber, payload) {
  const bytes = toBuffer(payload)
  return Buffer.concat([
    varint((fieldNumber << 3) | 2),
    varint(bytes.length),
    bytes,
  ])
}

function varintField(fieldNumber, value) {
  return Buffer.concat([
    varint(fieldNumber << 3),
    varint(value),
  ])
}

/**
 * Parchea proto.Message.encode una sola vez en memoria para envolver
 * únicamente los stickers registrados con audio en el formato nativo de
 * WhatsApp Sound Stickers:
 *   Message (field 134: audioStickerMessage)
 *     -> field 1 (wrapper)
 *       -> field 26 (StickerMessage + field 24 = 0 + field 26 = AudioMessage)
 */
export function installSoundStickerPatch() {
  if (global.__gojoSoundStickerPatched) return

  if (
    !proto?.Message?.encode ||
    !proto?.Message?.StickerMessage?.encode ||
    !proto?.Message?.AudioMessage?.encode
  ) {
    throw new Error('Esta versión de Baileys no expone los encoders protobuf necesarios.')
  }

  const originalEncode = proto.Message.encode
  const encodeSticker = proto.Message.StickerMessage.encode
  const encodeAudio = proto.Message.AudioMessage.encode

  proto.Message.encode = function patchedSoundStickerEncode(message, writer) {
    const sticker = message?.stickerMessage
    const rawHash = sticker?.fileSha256
    if (!sticker || !rawHash) {
      return originalEncode.call(this, message, writer)
    }

    const hash = toBuffer(rawHash).toString('hex')
    const audioMessage = global.__gojoSoundStickerMap.get(hash)
    if (!audioMessage) {
      return originalEncode.call(this, message, writer)
    }

    const rest = { ...message }
    delete rest.stickerMessage

    const out = originalEncode.call(this, rest, writer)

    const stickerBytes = toBuffer(encodeSticker.call(proto.Message.StickerMessage, sticker).finish())
    const audioBytes = toBuffer(encodeAudio.call(proto.Message.AudioMessage, audioMessage).finish())

    const soundStickerBytes = Buffer.concat([
      stickerBytes,
      varintField(24, 0),
      ldField(26, audioBytes),
    ])

    const nested = ldField(26, soundStickerBytes)
    const wrapper = ldField(1, nested)

    out.uint32((134 << 3) | 2).bytes(wrapper)
    return out
  }

  global.__gojoSoundStickerPatched = true
}

// Pre-instalar el patch al cargar el módulo para no perder tiempo en el primer uso
try { installSoundStickerPatch() } catch {}

/**
 * Una sola llamada rápida a ffprobe solo si el mensaje no trae `seconds`.
 */
export async function probeDuration(inputPath, fallbackSeconds = 10) {
  let duration = fallbackSeconds > 0 ? fallbackSeconds : 10
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      inputPath,
    ], { timeout: 10_000 })
    const rawDur = Number.parseFloat(String(stdout || '').trim())
    if (Number.isFinite(rawDur) && rawDur > 0) duration = rawDur
  } catch {}
  return duration
}

/**
 * Inyecta EXIF (pack / autor) directamente en RAM con node-webpmux (sin archivos temporales).
 */
export async function injectWebpExifInMemory(webpBuffer, { packname = 'GOJO BOT 2.00', author = 'GUS', categories = ['🔊'] } = {}) {
  try {
    const img = new webp.Image()
    const json = {
      'sticker-pack-id': 'gojo-bot-2.00',
      'sticker-pack-name': packname,
      'sticker-pack-publisher': author,
      emojis: categories,
    }
    const exifAttr = Buffer.from([
      0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00,
      0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
    ])
    const jsonBuff = Buffer.from(JSON.stringify(json), 'utf-8')
    const exif = Buffer.concat([exifAttr, jsonBuff])
    exif.writeUIntLE(jsonBuff.length, 14, 4)

    await img.load(webpBuffer)
    img.exif = exif
    const out = await img.save(null)
    if (Buffer.isBuffer(out) && out.length > 0 && out.length <= 500 * 1024) {
      return out
    }
  } catch {}
  return webpBuffer
}

function getTurboPresets(durationSec) {
  // Presets ultra-rápidos (-compression_level 0) diseñados para acertar <= 495 KB
  // en UNA sola pasada manteniendo buena fluidez (12-15 FPS).
  if (durationSec <= 4) {
    return [
      { fps: 15, quality: 50, dim: 512 },
      { fps: 13, quality: 32, dim: 512 },
      { fps: 11, quality: 20, dim: 384 },
    ]
  }
  if (durationSec <= 7) {
    return [
      { fps: 14, quality: 36, dim: 512 },
      { fps: 12, quality: 24, dim: 512 },
      { fps: 10, quality: 16, dim: 384 },
    ]
  }
  return [
    { fps: 12, quality: 28, dim: 512 },
    { fps: 10, quality: 18, dim: 384 },
    { fps: 8, quality: 14, dim: 320 },
  ]
}

/**
 * Convierte un video a WebP animado 512x512 <= 495 KB a máxima velocidad
 * (-compression_level 0, flags=fast_bilinear, -threads 0).
 */
export async function encodeAnimatedStickerWebp(inputPath, outputPath, durationSec) {
  const presets = getTurboPresets(durationSec)

  let size = 0
  for (const preset of presets) {
    await execFileAsync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-threads', '0',
      '-i', inputPath,
      '-t', durationSec.toFixed(3),
      '-an',
      '-vf', `fps=${preset.fps},scale=${preset.dim}:${preset.dim}:flags=fast_bilinear:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,setsar=1`,
      '-c:v', 'libwebp',
      '-lossless', '0',
      '-q:v', String(preset.quality),
      '-compression_level', '0',
      '-preset', 'default',
      '-loop', '0',
      '-vsync', '0',
      outputPath,
    ], { maxBuffer: 4 * 1024 * 1024, timeout: 60_000 })

    const stat = await fsp.stat(outputPath)
    size = stat.size
    if (size > 0 && size <= MAX_STICKER_BYTES) break
  }

  if (!size || size > 500 * 1024) {
    throw new Error('El video es demasiado pesado para un sticker animado de 500 KB. Intenta con un clip más corto.')
  }

  return await fsp.readFile(outputPath)
}

/**
 * Genera un sticker animado WebP de ondas neón estilo Gojo a partir de un audio (turbo).
 */
export async function encodeWaveformStickerWebp(inputPath, outputPath, durationSec) {
  const presets = [
    { fps: 12, quality: 40 },
    { fps: 10, quality: 25 },
  ]

  let size = 0
  for (const preset of presets) {
    await execFileAsync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-threads', '0',
      '-i', inputPath,
      '-t', durationSec.toFixed(3),
      '-filter_complex', `[0:a]showwaves=s=512x512:mode=cline:rate=${preset.fps}:colors=0x00D4FF|0x8B5CF6,format=rgba[v]`,
      '-map', '[v]',
      '-c:v', 'libwebp',
      '-lossless', '0',
      '-q:v', String(preset.quality),
      '-compression_level', '0',
      '-preset', 'default',
      '-loop', '0',
      '-an',
      '-vsync', '0',
      outputPath,
    ], { maxBuffer: 4 * 1024 * 1024, timeout: 60_000 })

    const stat = await fsp.stat(outputPath)
    size = stat.size
    if (size > 0 && size <= MAX_STICKER_BYTES) break
  }

  if (!size) throw new Error('No se pudo generar el sticker de ondas.')
  return await fsp.readFile(outputPath)
}

/**
 * Convierte audio a Ogg/Opus mono 32 kbps (48 kHz) en dos pasadas (corre en paralelo al video).
 * Devuelve null si el video no tiene pista de audio.
 */
export async function encodeStickerOpusAudio(inputPath, outputPath, durationSec) {
  const pass1Path = `${outputPath}.p1.ogg`
  const audioDur = Math.max(0.5, durationSec - 0.05)

  try {
    await execFileAsync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-threads', '0',
      '-i', inputPath,
      '-t', audioDur.toFixed(3),
      '-map', '0:a:0',
      '-vn',
      '-c:a', 'libopus',
      '-b:a', '64k',
      '-ar', '48000',
      '-application', 'audio',
      '-f', 'ogg',
      pass1Path,
    ], { maxBuffer: 4 * 1024 * 1024, timeout: 45_000 })

    await execFileAsync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-threads', '0',
      '-i', pass1Path,
      '-vn',
      '-c:a', 'libopus',
      '-b:a', '32k',
      '-ac', '1',
      '-ar', '48000',
      '-application', 'audio',
      '-f', 'ogg',
      outputPath,
    ], { maxBuffer: 4 * 1024 * 1024, timeout: 45_000 })
  } catch (err) {
    const msg = String(err?.stderr || err?.message || '')
    if (/matches no streams|does not contain any stream/i.test(msg)) {
      return null
    }
    throw err
  } finally {
    fsp.unlink(pass1Path).catch(() => {})
  }

  const audioBuffer = await fsp.readFile(outputPath)
  return audioBuffer.length ? audioBuffer : null
}

/**
 * Sube el sticker WebP + audio Ogg/Opus en paralelo y envía UN SOLO Sound Sticker nativo.
 */
export async function sendNativeSoundSticker(sock, jid, stickerBuffer, audioBuffer, options = {}) {
  installSoundStickerPatch()

  if (typeof sock.waUploadToServer !== 'function') {
    throw new Error('El socket no expone waUploadToServer en esta versión de Baileys.')
  }

  const uploadOptions = { upload: sock.waUploadToServer }
  const [stickerUpload, audioUpload] = await Promise.all([
    prepareWAMessageMedia({ sticker: stickerBuffer }, uploadOptions),
    prepareWAMessageMedia({
      audio: audioBuffer,
      mimetype: 'audio/ogg; codecs=opus',
      ptt: false,
    }, uploadOptions),
  ])

  const stickerMessage = stickerUpload?.stickerMessage
  const audioMessage = audioUpload?.audioMessage

  if (!stickerMessage?.fileSha256 || !audioMessage?.url || !audioMessage?.mediaKey) {
    throw new Error('No se pudieron obtener los metadatos de subida del sticker o audio.')
  }

  stickerMessage.isAnimated = options.isAnimated !== undefined ? Boolean(options.isAnimated) : true

  if (options.seconds && !audioMessage.seconds) {
    audioMessage.seconds = Math.max(1, Math.round(options.seconds))
  }

  const hash = toBuffer(stickerMessage.fileSha256).toString('hex')
  global.__gojoSoundStickerMap.set(hash, audioMessage)

  try {
    const generated = generateWAMessageFromContent(
      jid,
      { stickerMessage },
      {
        userJid: sock.user?.id,
        ...(options.quoted ? { quoted: options.quoted } : {}),
      }
    )

    await sock.relayMessage(jid, generated.message, {
      messageId: generated.key.id,
    })

    return generated.key.id
  } finally {
    global.__gojoSoundStickerMap.delete(hash)
  }
}
