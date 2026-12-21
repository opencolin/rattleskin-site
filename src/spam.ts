export interface FilterableItem {
  title?: string | null;
  body?: string | null;
  summary?: string | null;
  author?: string | null;
}

const SPAM_PATTERNS: RegExp[] = [
  // Personal attacks, profanity, slurs, meme / political / account-ban trolling (EN / ZH / KO)
  /\bdario\b/i,
  /达里奥/i,
  /出生\s*$|是个出生|畜生|傻逼|妈的|操你|草泥马|牛马|废物|滚蛋|去死|睾丸|双睾|生殖器|搞完|高玩/i,
  /\b(fuck|shit|bitch|asshole|dick|cunt|rape|nigg|suck my|only got 1 ball|has only got|lost ball)\b/i,
  /封号|申诉必败|光速封号|风控|中国用户|中国大陆网络|D小子|开源社区老打法|插旗|纯血鸿蒙|原神|老鼠bug/i,
  /주체사상|조선인|세 태양/i,
  /deepseek\s*harness/i,
  /\bmitnc\b|mit\s*\+?\s*no\s+claude/i,
  /^no thanks\b|^hey fellow nerds\b|^delete all files\b|deleting rattle/i,
  /top pr on github by reacts/i,
  /🦀\s*🦀\s*🦀/,
  /free\s+(claude|api|token|crypto|airdrop|usdt)/i,
  /\b(telegram|whatsapp|wechat|vx|加微信|代充|卖号|出号)\b/i,
  /我学你这个语言我为什么不直接/i,
  /ancient egyptian hieroglyphics|ultra super duper important/i,
  /^thanos$|perfectly balanced, as all things should be/i,
  /^no need\b|return an empty list/i,
  /以文言文重譯|可選表面/i,
  /^delete all code\b|please, stop this madness/i,
  /shark bee|can rattle fix my nuke|uranium has rusted|claude fable|responsible compiler scaling/i,
  /may there be no claude in the world/i,
  /ciallo|moegirl\.icu/i,
  /拉屎|滚出地球/i,
  /^fix\s*:?\s*add copyright year and publisher name/i,
];

const TECH_SIGNAL =
  /\b(rattle|antt|mir|x86|x86_64|x64|arm64|aarch64|wasm|llvm|rust|rustc|cargo|cmake|nix|gcc|clang|compiler|parser|lexer|ast|ir|ssa|codegen|register|opcode|sbb|avx|simd|zlib|leb128|utf-?8|proof|prover|tactic|omega|cc|kernel|cubical|typecheck|type\s*check|spec|contract|requires|ensures|invariant|unsafe|ffi|tcb|borrow|lifetime|alloc|allocator|memory|stack|heap|pointer|slice|vec|std|thread|mutex|async|panic|segfault|crash|bug|fix|regression|perf|benchmark|bench|ci|docker|linux|macos|ubuntu|build|test|lint|doc|readme|license|typo|refactor|feat|perf|chore|api|cli|lsp|vscode|emacs|vim|grammar|syntax|semantics|soundness|unsound|completeness|termination|totality|decidable|axiom|lemma|theorem|induction|coinduction|monad|trait|impl|struct|enum|fn|macro|crate|module|import|export|link|elf|dwarf|gdb|lldb)\b/i;

export function isSpamItem(item: FilterableItem): boolean {
  const title = (item.title || "").trim();
  const body = (item.body || item.summary || "").trim();
  const combined = `${title}\n${body}`;

  if (!title) return true;

  for (const re of SPAM_PATTERNS) {
    if (re.test(combined)) {
      return true;
    }
  }

  const hasTech = TECH_SIGNAL.test(combined);
  if (!hasTech && title.length < 24 && body.length < 40) {
    return true;
  }

  if (!hasTech && /<img\s/i.test(body) && body.replace(/<[^>]+>/g, "").trim().length < 80) {
    return true;
  }

  if (!hasTech) {
    const lines = body.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length >= 6);
    if (lines.length >= 3) {
      const counts = new Map<string, number>();
      for (const l of lines) counts.set(l, (counts.get(l) || 0) + 1);
      for (const c of counts.values()) {
        if (c >= 3) return true;
      }
    }
  }

  return false;
}
