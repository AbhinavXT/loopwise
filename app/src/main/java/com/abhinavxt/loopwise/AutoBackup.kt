package com.abhinavxt.loopwise

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import org.json.JSONArray
import java.io.File
import java.time.LocalDate
import java.util.UUID
import java.util.concurrent.Executors

/**
 * Automatic progress backup, device sync and recording copies.
 *
 * The pages send a snapshot of their localStorage after every change; it is kept in:
 *
 * - files/progress.json, the latest snapshot. Android Auto Backup copies it to the
 *   user's Google account (see res/xml/backup_rules.xml), so it survives a reinstall.
 * - files/backups/YYYY-MM-DD.json, one per day for the last [KEEP_DAYS] days.
 * - "Loopwise backup.json" in a folder the user picked (optional), which survives an
 *   uninstall even without Google backup.
 *
 * Sync: with it on, each device also writes "Loopwise sync <id>.json" to the folder and
 * reads the other devices' files. A folder that another app keeps in sync between devices
 * (Syncthing, a cloud provider that supports folders) makes progress follow you. Each
 * device writes only its own file, so the sync tool never sees two devices edit one file.
 *
 * Recordings: with a folder chosen, each recording is also saved there as a .webm file
 * (the newest [KEEP_RECORDINGS]); they are too big for Google's backup.
 */
object AutoBackup {
    private const val PREFS = "backup"
    private const val KEEP_DAYS = 14
    private const val KEEP_RECORDINGS = 20
    private const val FOLDER_FILE = "Loopwise backup.json"
    private const val SYNC_PREFIX = "Loopwise sync "
    const val RECORDING_PREFIX = "Loopwise recording "
    private const val MAX_BYTES = 8 * 1024 * 1024

    /** Writes happen off the JavaScript thread and one at a time. */
    private val io = Executors.newSingleThreadExecutor()

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private fun latestFile(ctx: Context) = File(ctx.filesDir, "progress.json")
    private fun dailyDir(ctx: Context) = File(ctx.filesDir, "backups")

    /**
     * This install's id. Kept in the "backup" preferences, which Auto Backup leaves out,
     * so a phone restored from another phone's backup gets an id of its own.
     */
    fun deviceId(ctx: Context): String = prefs(ctx).getString("deviceId", null)
        ?: UUID.randomUUID().toString().take(8).also { prefs(ctx).edit().putString("deviceId", it).apply() }

    fun deviceName(): String = listOf(Build.MANUFACTURER, Build.MODEL).distinct().joinToString(" ").trim()

    fun save(ctx: Context, json: String) {
        if (json.length > MAX_BYTES) return
        val app = ctx.applicationContext
        io.execute {
            val latest = latestFile(app)
            if (latest.exists() && latest.readText() == json) return@execute
            writeAtomically(latest, json)
            val dir = dailyDir(app).apply { mkdirs() }
            writeAtomically(File(dir, "${LocalDate.now()}.json"), json)
            dir.listFiles()?.sortedByDescending { it.name }?.drop(KEEP_DAYS)?.forEach { it.delete() }
            prefs(app).edit().putLong("savedAt", System.currentTimeMillis()).apply()
            folder(app)?.let { tree ->
                runCatching { writeFile(app, tree, FOLDER_FILE, "application/json", json.toByteArray()) }
                if (syncOn(app)) runCatching { writeFile(app, tree, syncName(app), "application/json", json.toByteArray()) }
            }
        }
    }

    /** The latest snapshot, or "" if there is none. */
    fun latest(ctx: Context): String = latestFile(ctx).takeIf { it.exists() }?.readText() ?: ""

    fun savedAt(ctx: Context): Long = prefs(ctx).getLong("savedAt", 0)

    private fun writeAtomically(f: File, text: String) {
        val tmp = File(f.parentFile, f.name + ".tmp")
        tmp.writeText(text)
        if (!tmp.renameTo(f)) { f.delete(); tmp.renameTo(f) }
    }

    // ---- folder (Storage Access Framework) ----

    fun folder(ctx: Context): Uri? = prefs(ctx).getString("folder", null)?.let(Uri::parse)

    /** The folder's name as the file picker shows it, or "" if none is chosen. */
    fun folderName(ctx: Context): String {
        val tree = folder(ctx) ?: return ""
        return runCatching {
            ctx.contentResolver.query(root(tree), arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME), null, null, null)
                ?.use { if (it.moveToFirst()) it.getString(0) else null }
        }.getOrNull() ?: "chosen folder"
    }

    fun setFolder(ctx: Context, tree: Uri?) {
        val old = folder(ctx)
        if (old != null && old != tree) {
            runCatching { ctx.contentResolver.releasePersistableUriPermission(old, RW) }
        }
        if (tree == null) {
            prefs(ctx).edit().remove("folder").putBoolean("sync", false).apply()
            return
        }
        ctx.contentResolver.takePersistableUriPermission(tree, RW)
        prefs(ctx).edit().putString("folder", tree.toString()).apply()
        val json = latest(ctx)
        if (json.isNotEmpty()) io.execute {
            runCatching { writeFile(ctx.applicationContext, tree, FOLDER_FILE, "application/json", json.toByteArray()) }
        }
    }

    private const val RW = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION

    private fun root(tree: Uri) = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))

    /** (document id, display name) of each file in the folder. */
    private fun children(ctx: Context, tree: Uri): List<Pair<String, String>> {
        val uri = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(root(tree)))
        val out = mutableListOf<Pair<String, String>>()
        ctx.contentResolver.query(
            uri,
            arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME),
            null, null, null,
        )?.use { c -> while (c.moveToNext()) out += c.getString(0) to c.getString(1) }
        return out
    }

    private fun writeFile(ctx: Context, tree: Uri, name: String, mime: String, bytes: ByteArray) {
        val cr = ctx.contentResolver
        val target = children(ctx, tree).firstOrNull { it.second == name }
            ?.let { DocumentsContract.buildDocumentUriUsingTree(tree, it.first) }
            ?: DocumentsContract.createDocument(cr, root(tree), mime, name)
            ?: return
        cr.openOutputStream(target, "wt")?.use { it.write(bytes) }
    }

    private fun delete(ctx: Context, tree: Uri, docId: String) {
        runCatching { DocumentsContract.deleteDocument(ctx.contentResolver, DocumentsContract.buildDocumentUriUsingTree(tree, docId)) }
    }

    // ---- sync between devices ----

    fun syncOn(ctx: Context) = folder(ctx) != null && prefs(ctx).getBoolean("sync", false)

    fun setSync(ctx: Context, on: Boolean) {
        prefs(ctx).edit().putBoolean("sync", on && folder(ctx) != null).apply()
        val tree = folder(ctx) ?: return
        val app = ctx.applicationContext
        io.execute {
            if (on) {
                val json = latest(app)
                if (json.isNotEmpty()) runCatching { writeFile(app, tree, syncName(app), "application/json", json.toByteArray()) }
            } else {
                runCatching { children(app, tree).filter { it.second == syncName(app) }.forEach { delete(app, tree, it.first) } }
            }
        }
    }

    private fun syncName(ctx: Context) = "$SYNC_PREFIX${deviceId(ctx)}.json"

    /** The other devices' snapshots, as a JSON array of their file contents. Blocking. */
    fun otherDevices(ctx: Context): String {
        val tree = folder(ctx) ?: return "[]"
        if (!syncOn(ctx)) return "[]"
        val own = syncName(ctx)
        val out = JSONArray()
        runCatching {
            children(ctx, tree)
                .filter { it.second.startsWith(SYNC_PREFIX) && it.second.endsWith(".json") && it.second != own }
                .forEach { (id, _) ->
                    ctx.contentResolver.openInputStream(DocumentsContract.buildDocumentUriUsingTree(tree, id))
                        ?.use { s -> s.readBytes().takeIf { it.size < MAX_BYTES }?.let { out.put(String(it)) } }
                }
        }
        return out.toString()
    }

    // ---- recordings ----

    /** Copies a recording into the folder and keeps only the newest [KEEP_RECORDINGS]. */
    fun saveRecording(ctx: Context, name: String, bytes: ByteArray) {
        val tree = folder(ctx) ?: return
        val app = ctx.applicationContext
        io.execute {
            runCatching {
                writeFile(app, tree, name, "audio/webm", bytes)
                // Names start with the date and time, so sorting by name sorts by age.
                children(app, tree).filter { it.second.startsWith(RECORDING_PREFIX) }
                    .sortedByDescending { it.second }.drop(KEEP_RECORDINGS)
                    .forEach { delete(app, tree, it.first) }
            }
        }
    }

    fun deleteRecording(ctx: Context, name: String) {
        val tree = folder(ctx) ?: return
        val app = ctx.applicationContext
        io.execute { runCatching { children(app, tree).filter { it.second == name }.forEach { delete(app, tree, it.first) } } }
    }
}
