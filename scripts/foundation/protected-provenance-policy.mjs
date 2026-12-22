// Offline-testable policy loader. It does not run a probe or change a merge decision.
// Production callers must supply an authenticated, trusted GitHub API adapter
// from the already trusted installation, never code or input from the PR checkout.
const policyPath = '.github/protected-review-provenance.json';
const sha = /^[a-f0-9]{40}$/;
const repo = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const deny = reason => ({ ok: false, reason });

function parsePolicy(bytes, repository, repositoryId) {
  if (typeof bytes !== 'string' || bytes.length > 8192) return null;
  const policy = JSON.parse(bytes);
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) return null;
  // JSON.parse keeps the last duplicate. Count decoded key tokens in the raw
  // valid JSON first, so escaped aliases of a key cannot silently override it.
  const keys = [...bytes.matchAll(/"(?:[^"\\]|\\.)*"([ \t\r\n]*:)?/g)]
    .filter(match => match[1])
    .map(match => JSON.parse(match[0].slice(0, -match[1].length)));
  const allowed = ['nativeReviewerIds', 'repository', 'repositoryId', 'codexReviewerBotId', 'builderBotIds'];
  if (new Set(keys).size !== keys.length || keys.some(key => !allowed.includes(key))) return null;
  const { nativeReviewerIds: ids, codexReviewerBotId: botId, builderBotIds: builders } = policy;
  const hasBot = Object.hasOwn(policy, 'codexReviewerBotId');
  const positive = id => Number.isSafeInteger(id) && id >= 1;
  // NO-AI-MERGE-1221: numeric GitHub Bot IDs whose GitHub-signed (web-flow) commits count as
  // attributed authorship. Only a human native reviewer can then approve: a builder is never
  // also the review bot, and the key is refused without at least one native reviewer.
  if (Object.hasOwn(policy, 'builderBotIds') && (!Array.isArray(builders) || !builders.length ||
      builders.length > 4 || new Set(builders).size !== builders.length || !builders.every(positive) ||
      (hasBot && builders.includes(botId)) || !Array.isArray(ids) || !ids.length)) return null;
  if (policy.repository !== repository || policy.repositoryId !== repositoryId ||
      (hasBot && !positive(botId)) ||
      !Array.isArray(ids) || (!ids.length && !hasBot) || ids.length > 16 ||
      new Set(ids).size !== ids.length ||
      !ids.every(id => typeof id === 'string' && /^U_[A-Za-z0-9_-]+$/.test(id))) return null;
  return policy;
}

export async function loadProtectedProvenancePolicy(github, { repository, pr, head }) {
  if (typeof repository !== 'string' || !repo.test(repository) ||
      !Number.isSafeInteger(pr) || pr < 1 || typeof head !== 'string' || !sha.test(head)) {
    return deny('invalid exact pull request target');
  }
  try {
    const trusted = await github.repository(repository);
    const id = trusted?.node_id;
    const branch = trusted?.default_branch;
    if (trusted?.full_name !== repository || typeof id !== 'string' || !id ||
        typeof branch !== 'string' || !branch) return deny('unverified repository or default branch');
    const stillTargets = p => p?.number === pr && p.state === 'open' && p.draft === false &&
      p.head?.sha === head && p.head.repo?.node_id === id &&
      p.base?.ref === branch && p.base.repo?.node_id === id;
    if (!stillTargets(await github.pullRequest(repository, pr))) return deny('unverified pull request target');
    const tip = await github.branchTip(repository, branch);
    if (typeof tip !== 'string' || !sha.test(tip)) return deny('unverified default branch tip');

    // The adapter must request the fixed path with GitHub's Contents API ref=tip
    // (full object ID), reject non-file/symlink/truncated data, and return its decoded text.
    const bytes = await github.fileAtCommit(repository, policyPath, tip);
    if (bytes == null) return deny('repository has not opted in');
    const policy = parsePolicy(bytes, repository, id);
    if (!policy) return deny('malformed or mismatched trusted policy');
    const current = await github.repository(repository);
    if (current?.full_name !== repository || current.node_id !== id ||
        current.default_branch !== branch || await github.branchTip(repository, branch) !== tip ||
        !stillTargets(await github.pullRequest(repository, pr))) return deny('pull request or trusted base moved');
    return { ok: true, policy, baseCommit: tip };
  } catch {
    return deny('trusted policy evidence could not be read');
  }
}
