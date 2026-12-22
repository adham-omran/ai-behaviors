import { fileURLToPath } from "node:url"
import { realpathSync } from "node:fs"
import { dirname, join } from "node:path"

// Resolve the real hooks dir even when this file is symlinked into the
// OpenCode plugin dir, so inject-behaviors.sh (its sibling) is always found.
const HOOK_SCRIPT = join(
  dirname(realpathSync(fileURLToPath(import.meta.url))),
  "inject-behaviors.sh",
)

// OpenCode's chat.message analog of Claude Code's UserPromptSubmit hook.
// Reuses inject-behaviors.sh unchanged: feeds it the turn on stdin, appends
// the behavior context it returns as a synthetic (model-visible) text part.
export const AiBehaviors = async ({ $, worktree, directory }) => ({
  // pre:  output.parts is the current user turn's parts.
  // post: on a hashtag match, exactly one synthetic text part is appended;
  //       otherwise output.parts is left untouched.
  // inv:  never throws out of the hook — a failure must not break the turn.
  "chat.message": async (input, output) => {
    const prompt = output.parts
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\n")
    if (!prompt.trim()) return

    const request = JSON.stringify({
      prompt,
      session_id: input.sessionID ?? "",
      cwd: worktree ?? directory ?? "",
    })

    const result = await $`bash ${HOOK_SCRIPT} < ${Buffer.from(request)}`
      .quiet()
      .nothrow()
    if (result.exitCode !== 0) return

    const stdout = result.stdout.toString().trim()
    if (!stdout) return

    let context
    try {
      context = JSON.parse(stdout)?.hookSpecificOutput?.additionalContext
    } catch {
      return
    }
    if (!context) return

    output.parts.push({ type: "text", text: context, synthetic: true })
  },
})
