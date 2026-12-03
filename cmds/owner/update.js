import fs from 'fs'
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import { exec } from 'child_process'
import { promisify } from 'util'

const execAsync = promisify(exec)
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const cmdsRoot = path.resolve(__dirname, '..')
const projectRoot = path.resolve(__dirname, '../..')

async function reloadCommands(dir = cmdsRoot) {
  const commandsMap = new Map()
  const plugins = {}
  const cmdsExecute = []

  async function readCommands(folder) {
    const files = fs.readdirSync(folder)
    for (const file of files) {
      const fullPath = path.join(folder, file)
      if (fs.lstatSync(fullPath).isDirectory()) {
        await readCommands(fullPath)
      } else if (file.endsWith('.js')) {
        try {
          const mod = await import(`${pathToFileURL(fullPath).href}?update=${Date.now()}`)
          const cmd = mod?.default
          const key = path.relative(cmdsRoot, fullPath).replace(/\\/g, '/').replace(/\.ts$/, '')
          const dirname = path.dirname(fullPath)
          const allFn = typeof cmd?.all === 'function' ? cmd.all : typeof mod?.all === 'function' ? mod.all : null
          const beforeFn = typeof cmd?.before === 'function' ? cmd.before : typeof mod?.before === 'function' ? mod.before : null

          plugins[key] = { ...mod, dirname, ...(beforeFn ? { before: beforeFn } : {}), ...(allFn ? { all: allFn } : {}) }
          if (allFn) cmdsExecute.push({ key, type: 'all', fn: allFn, dirname })
          if (beforeFn) cmdsExecute.push({ key, type: 'before', fn: beforeFn, dirname })

          if (typeof cmd?.run !== 'function') continue
          const cmds = Array.isArray(cmd.command) ? cmd.command : cmd.command ? [cmd.command] : []
          const keys = cmds.filter(Boolean).length > 0 ? cmds.filter(Boolean).map(c => c.toLowerCase()) : cmd.customPrefix ? [key.split('/').pop().toLowerCase()] : []

          for (const c of keys) {
            commandsMap.set(c, {
              pluginKey: key,
              run: cmd.run,
              category: cmd.category ?? 'general',
              description: cmd.description ?? cmd.desc ?? '',
              isOwner: Boolean(cmd.isOwner || cmd.owner),
              isAdmin: cmd.isAdmin ?? false,
              botAdmin: cmd.botAdmin ?? false,
              customPrefix: cmd.customPrefix ?? null,
            })
          }
        } catch (err) {
          console.error(`Error recargando comando ${file}:`, err)
        }
      }
    }
  }

  await readCommands(dir)
  global.comandos = commandsMap
  global.plugins = plugins
  global.cmdsExecute = cmdsExecute

  // Recargar settings.js para aplicar cambios en global.owner / global.my
  try {
    const settingsPath = path.join(projectRoot, 'settings.js')
    if (fs.existsSync(settingsPath)) {
      await import(`${pathToFileURL(settingsPath).href}?update=${Date.now()}`)
    }
  } catch (err) {
    console.error('Error recargando settings.js:', err)
  }
}

export default {
  command: ['fix', 'update', 'gitpull'],
  category: 'owner',
  desc: 'Actualiza el bot desde GitHub y recarga los comandos',
  isOwner: true,
  run: async ({ msg, sock }) => {
    const targetChat = msg.chat || msg.key.remoteJid
    await sock.sendMessage(targetChat, { text: '⏳ Guardando cambios y actualizando... Espera un momento' }, { quoted: msg })

    let stashed = false
    try {
      const { stdout: statusOut } = await execAsync('git status --porcelain --untracked-files=no', { cwd: projectRoot })
      if (statusOut.trim()) {
        const { stdout: stashOut } = await execAsync('git stash push -m "auto-fix"', { cwd: projectRoot })
        stashed = !stashOut.includes('No local changes to save')
      }

      const { stdout: pullOut, stderr: pullErr } = await execAsync('git pull', { cwd: projectRoot, timeout: 60000 })

      let stashNote = ''
      if (stashed) {
        try {
          await execAsync('git stash pop', { cwd: projectRoot })
          stashNote = '\n\nꕥ *Tus cambios locales se mantuvieron*'
        } catch (popErr) {
          stashNote = `\n\n⚠️ *Aviso al restaurar cambios locales:* ${popErr.message}`
        }
      }

      await reloadCommands(cmdsRoot)

      let msg2 = ''
      if (pullOut.includes('Already up to date') || pullOut.includes('Already up-to-date')) {
        msg2 = 'ꕥ *Estado:* Todo está actualizado\nꕥ *Comandos:* Recargados correctamente'
      } else {
        const output = (pullOut || pullErr || '').trim().slice(0, 1500)
        msg2 = `✅ *Actualización completada*\n\n${output}${stashNote}\nꕥ *Comandos:* Recargados correctamente`
      }

      await sock.sendMessage(targetChat, { text: msg2 }, { quoted: msg })
    } catch (error) {
      if (stashed) {
        try { await execAsync('git stash pop', { cwd: projectRoot }) } catch {}
      }
      await sock.sendMessage(targetChat, { text: `❌ *Error al actualizar:*\n${error.stderr || error.message}` }, { quoted: msg })
    }
  }
}
