// Quotes are copied word for word from Nakamoto, "Bitcoin: A Peer-to-Peer Electronic Cash System" (2008).
export const PAPER = "Nakamoto, Bitcoin whitepaper (2008)";

export const NODES = [
  { id: "block", name: "Block", meaning: "A bundle of new transactions", quote: "Each node collects new transactions into a block.", section: 5 },
  { id: "hash", name: "Hash", meaning: "A fingerprint of the block's data", quote: "A timestamp server works by taking a hash of a block of items to be timestamped", section: 3 },
  { id: "chain", name: "Chain link", meaning: "Each block carries the previous block's hash", quote: "Each timestamp includes the previous timestamp in its hash, forming a chain", section: 3 },
  { id: "pow", name: "Proof of work", meaning: "Costly work that makes old blocks hard to change", quote: "the block cannot be changed without redoing the work.", section: 4 },
  { id: "miners", name: "Miners", meaning: "Nodes that build on the longest chain", quote: "Nodes always consider the longest chain to be the correct one and will keep working on extending it.", section: 5 },
  { id: "double", name: "Double-spend", meaning: "Spending the same coin twice, which the chain prevents", quote: "the payee can't verify that one of the owners did not double-spend the coin.", section: 2 },
];

export const EDGES = [
  ["block", "hash"],
  ["hash", "chain"],
  ["chain", "pow"],
  ["pow", "miners"],
  ["miners", "block"],
  ["chain", "double"],
  ["pow", "double"],
];

export const nextStep = (step, action) => (action === "select" ? 0 : action === "next" ? (step + 1) % NODES.length : step);
