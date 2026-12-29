# Learning from a GitHub repository

1. Paste a link: `https://github.com/owner/name`, or `owner/name`. Add `/tree/main/docs` to pre-select one folder.
2. The app asks GitHub for the branch, the latest commit and the file list (3 requests). Nothing is downloaded or saved yet.
3. Choose files. README files, documentation and main source files are ticked first, up to 300.
4. The chosen files are downloaded **at exactly that commit** and read as text.

**Code is never run, installed or built.** The app doesn't clone the repository and doesn't execute anything from it.

## Left out

- Dependency, build and tool folders (`node_modules`, `vendor`, `dist`, `.git`, `.github`, …), lock files and generated or minified files
- Files that may hold secrets (`.env`, `*.pem`, `*.tfstate`, `credentials`, …). Templates such as `.env.example` are allowed
- Pictures, archives and other non-text files, symbolic links and submodules
- Files over 200 KB

The server applies the same rules again when you press **Add**, so the browser can't request an excluded file.

## Get latest version

**Material and privacy → Get latest version** compares the new commit with the indexed one:

- Unchanged files aren't downloaded, read or indexed again.
- Changed files are read again, and only passages with new text are sent for indexing.
- Removed files disappear.
- Your reading position stays if the section still exists.
- If anything fails, the indexed version stays usable.

Adding the same repository and branch again changes the file selection instead of making a copy.

## Limits and safety

- Public repositories only. **Never paste a personal access token**; there is no field for it.
- Without a login, GitHub allows 60 requests per hour from one internet address. File downloads don't count towards this. The app says how long to wait.
- Only `api.github.com` and `raw.githubusercontent.com` are contacted. Other addresses and redirects to other sites are refused.
- For very large repositories GitHub returns part of the file list. The app tells you when this happens.
