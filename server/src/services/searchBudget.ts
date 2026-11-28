import { promises as fs } from "node:fs";
import path from "node:path";
import { config } from "../config.js";

const FILE = path.resolve("./data/search-usage.json");

export interface SearchUsage { month: string; used: number }

async function readUsage(): Promise<SearchUsage> {
  const month = new Date().toISOString().slice(0, 7); // "2026-11"
  try {
    const u = JSON.parse(await fs.readFile(FILE, "utf8"));
    return u.month === month ? { month, used: Number(u.used) || 0 } : { month, used: 0 };
  } catch {
    return { month, used: 0 };
  }
}

async function writeUsage(u: SearchUsage) {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(u));
}

/** Returns null if the monthly budget allows a search; otherwise an explanatory message. */
export async function checkBudget(): Promise<string | null> {
  const u = await readUsage();
  if (u.used >= config.searchMonthlyLimit) {
    return `SEARCH_LIMIT: ${u.used} of ${config.searchMonthlyLimit} monthly web searches already used. Tell the user the monthly web-search budget is exhausted and searches will be available again on the 1st of next month. Answer from your own knowledge instead.`;
  }
  return null;
}

export async function recordSearch() {
  const u = await readUsage();
  await writeUsage({ month: u.month, used: u.used + 1 });
}

export async function searchStatus(): Promise<{ limit: number; used: number; remaining: number }> {
  const u = await readUsage();
  return {
    limit: config.searchMonthlyLimit,
    used: u.used,
    remaining: Math.max(0, config.searchMonthlyLimit - u.used),
  };
}
