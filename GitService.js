/**
 * GitService - Simple wrapper around Git commands for a desktop app.
 * Uses child_process.execFile to avoid shell injection.
 * Provides structured responses for common Git operations.
 */

const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

/**
 * Standard response structure.
 */
function GitResponse(success, data, error, stderr) {
  return { success, data: data || undefined, error: error || undefined, stderr: stderr || undefined };
}

/**
 * Runs a git command with arguments in the given directory.
 * Resolves on exit code 0 with { stdout, stderr }.
 * Rejects with an Error containing stdout/stderr on non-zero exit.
 */
async function git(args, opts) {
  try {
    const { stdout, stderr } = await execFileAsync('git', args, { cwd: opts.cwd, maxBuffer: 1024 * 500 });
    return { stdout, stderr };
  } catch (err) {
    // err is an ExecException with stdout, stderr, etc.
    throw new Error(
      `Git command failed: ${err.message}\nStderr: ${err.stderr}\nStdout: ${err.stdout}`
    );
  }
}

/**
 * Checks whether the folder is a Git repository.
 */
async function checkIsGitRepository(folderPath) {
  try {
    const { stdout } = await git(['rev-parse', '--is-inside-work-tree'], { cwd: folderPath });
    return stdout.trim() === 'true';
  } catch (e) {
    return false;
  }
}

/**
 * Ensures the folder is a Git repository; throws a user‑friendly error if not.
 */
async function ensureGitRepository(folderPath) {
  const valid = await checkIsGitRepository(folderPath);
  if (!valid) {
    throw new Error('The selected folder is not a Git repository.');
  }
}

/**
 * Initializes a new Git repository in the specified folder.
 */
async function initRepo(folderPath) {
  try {
    await git(['init'], { cwd: folderPath });
    return GitResponse(true, { initialized: true });
  } catch (err) {
    return GitResponse(
      false,
      null,
      'Failed to initialize repository. Please check the folder permissions.',
      err.message.split('\n')[1]?.replace('Stderr: ', '') ?? err.message
    );
  }
}

/**
 * Connects an existing local folder to a remote Git repository.
 * If the folder is not already a Git repository, it will be initialized first.
 */
async function connectRemote(folderPath, repoUrl) {
  try {
    // Ensure we have a repo (initialize if needed)
    const initResp = await initRepo(folderPath);
    if (!initResp.success) {
      return GitResponse(false, null, initResp.error, initResp.stderr);
    }

    // List existing remotes to avoid name collisions
    const { stdout: remotesStdout } = await git(['remote'], { cwd: folderPath });
    const remotes = remotesStdout.trim().split(/\s+/).filter(Boolean);
    let remoteName = 'origin';
    let counter = 1;
    while (remotes.includes(remoteName)) {
      remoteName = `origin${counter}`;
      counter++;
    }

    // Add the remote
    await git(['remote', 'add', remoteName, repoUrl], { cwd: folderPath });
    return GitResponse(true, { remoteAdded: true, remoteName });
  } catch (err) {
    return GitResponse(
      false,
      null,
      'Failed to connect to remote repository. Check the URL and your network.',
      err.message.split('\n')[1]?.replace('Stderr: ', '') ?? err.message
    );
  }
}

/**
 * Stages all changes and commits them with the given message.
 * The commit message is passed as an argument, so no shell escaping is needed.
 */
async function commitAll(folderPath, message) {
  try {
    await ensureGitRepository(folderPath);

    // Stage all changes
    await git(['add', '-A'], { cwd: folderPath });

    // Commit with the message as a separate argument
    await git(['commit', '-m', message], { cwd: folderPath });

    // Get the latest commit hash
    const { stdout } = await git(['rev-parse', 'HEAD'], { cwd: folderPath });
    const commitHash = stdout.trim();

    return GitResponse(true, { committed: true, commitHash });
  } catch (err) {
    const lowerMsg = err.message.toLowerCase();
    if (lowerMsg.includes('nothing to commit') || lowerMsg.includes('working tree clean')) {
      return GitResponse(false, null, 'No changes to commit.', err.message.split('\n')[1]?.replace('Stderr: ', ''));
    }
    return GitResponse(
      false,
      null,
      'Failed to commit changes. Please check your commit message and try again.',
      err.message.split('\n')[1]?.replace('Stderr: ', '') ?? err.message
    );
  }
}

/**
 * Pushes the current branch to its remote counterpart.
 * Detects the current branch and uses -u (set‑upstream) if no upstream is configured.
 */
async function push(folderPath) {
  try {
    await ensureGitRepository(folderPath);

    // Get current branch name
    const { stdout: branchStdout } = await git(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: folderPath });
    const branch = branchStdout.trim();

    // Check if an upstream is already configured for this branch
    let upstreamExists = false;
    try {
      // This command succeeds only if @{u} (upstream) exists
      await git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], { cwd: folderPath });
      upstreamExists = true;
    } catch (e) {
      // Upstream does not exist
      upstreamExists = false;
    }

    // Push with or without -u
    if (upstreamExists) {
      await git(['push'], { cwd: folderPath });
    } else {
      await git(['push', '-u', 'origin', branch], { cwd: folderPath });
    }

    return GitResponse(true, { pushed: true });
  } catch (err) {
    const lowerMsg = err.message.toLowerCase();
    if (lowerMsg.includes('authentication failed') || lowerMsg.includes('access denied')) {
      return GitResponse(false, null, 'Authentication failed. Check your credentials or token.', err.message.split('\n')[1]?.replace('Stderr: ', ''));
    }
    if (lowerMsg.includes('no upstream branch')) {
      return GitResponse(false, null, 'No upstream branch. Please set upstream with push -u or try again.', err.message.split('\n')[1]?.replace('Stderr: ', ''));
    }
    return GitResponse(
      false,
      null,
      'Failed to push changes. Check your network and repository permissions.',
      err.message.split('\n')[1]?.replace('Stderr: ', '') ?? err.message
    );
  }
}

/**
 * Pulls changes from the remote repository and merges into the current branch.
 */
async function pull(folderPath) {
  try {
    await ensureGitRepository(folderPath);
    const { stdout, stderr } = await git(['pull'], { cwd: folderPath });

    // Determine if anything changed: Git pull output contains "Already up to date." when no changes.
    const alreadyUpToDate = stdout.includes('Already up to date.') || stderr.includes('Already up to date.');
    const pulled = true;
    const updated = !alreadyUpToDate;

    return GitResponse(true, { pulled, updated });
  } catch (err) {
    const lowerMsg = err.message.toLowerCase();
    if (lowerMsg.includes('could not read from remote repository')) {
      return GitResponse(false, null, 'Cannot reach the remote repository. Check your network and the remote URL.', err.message.split('\n')[1]?.replace('Stderr: ', ''));
    }
    if (lowerMsg.includes('failed to merge')) {
      return GitResponse(false, null, 'Pull failed due to merge conflicts. Please resolve them and try again.', err.message.split('\n')[1]?.replace('Stderr: ', ''));
    }
    return GitResponse(
      false,
      null,
      'Failed to pull changes. See details for more information.',
      err.message.split('\n')[1]?.replace('Stderr: ', '') ?? err.message
    );
  }
}

/**
 * Gets the status of the repository (staged, modified, untracked files).
 */
async function getStatus(folderPath) {
  try {
    await ensureGitRepository(folderPath);
    // Use porcelain v1 with null terminator for safe parsing of paths with spaces
    const { stdout } = await git(['status', '--porcelain', '-z'], { cwd: folderPath });

    const staged = [];
    const modified = [];
    const untracked = [];

    // Split by null and filter out empty entries
    const entries = stdout.split('\0').filter(entry => entry.length > 0);

    for (const entry of entries) {
      // Each entry should be: <XY> <path>\0 (we already split by \0, so entry is <XY> <path>)
      if (entry.length < 3) { // At least "XY " (two status chars and a space)
        continue;
      }
      const xy = entry.substring(0, 2);
      // The third character should be a space (separator), skip it and take the rest as path
      const path = entry.substring(3);

      const index = xy[0];
      const worktree = xy[1];

      if (index !== ' ') staged.push(path);
      if (worktree === 'M') modified.push(path);
      if (xy === '??') untracked.push(path);
    }

    return GitResponse(true, { staged, modified, untracked });
  } catch (err) {
    return GitResponse(
      false,
      null,
      'Unable to retrieve repository status. Ensure the folder is a valid Git repository.',
      err.message.split('\n')[1]?.replace('Stderr: ', '') ?? err.message
    );
  }
}

/**
 * Helper to check if a folder is already a Git repository.
 */
async function isGitRepository(folderPath) {
  return checkIsGitRepository(folderPath);
}

module.exports = {
  initRepo,
  connectRemote,
  commitAll,
  push,
  pull,
  getStatus,
  isGitRepository
};