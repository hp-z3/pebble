import { bytesToBase64 } from "./wecom-crypto";

const textEncoder = new TextEncoder();

export interface GitHubCommitParams {
  token: string;
  repo: string;
  branch?: string;
  path: string;
  contentBase64: string;
  message: string;
}

export function utf8ToBase64(text: string): string {
  return bytesToBase64(textEncoder.encode(text));
}

function encodeRepoPath(path: string): string {
  return path
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

/**
 * Commits a single file directly to GitHub via the REST Contents API.
 */
export async function commitFileToGitHub(
  params: GitHubCommitParams
): Promise<void> {
  const branch = params.branch || "main";
  const encodedPath = encodeRepoPath(params.path);
  const apiUrl = `https://api.github.com/repos/${params.repo}/contents/${encodedPath}`;

  const response = await fetch(apiUrl, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${params.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "pebble-wecom-bot/0.1.0",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      message: params.message,
      content: params.contentBase64,
      branch,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    throw new Error(
      `GitHub commit failed (${response.status}) for ${params.path}: ${errorText}`
    );
  }
}
