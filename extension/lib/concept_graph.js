// Quotes are copied word for word from the paper, which is licensed CC BY 4.0 on arXiv.
export const PAPER = {
  title: "ReAct: Synergizing Reasoning and Acting in Language Models",
  cite: "Yao et al., ICLR 2023",
  url: "https://arxiv.org/abs/2210.03629",
  license: "CC BY 4.0",
};

export const TERM = { id: "react", name: "ReAct", meaning: "Reason and act in turns" };

// Each quote becomes one small source dot around its idea.
export const NODES = [
  {
    id: "thought", name: "Thought", meaning: "The model reasons in words, nothing changes outside",
    quotes: [
      { text: "a thought or a reasoning trace, does not affect the external environment, thus leading to no observation feedback.", section: "2" },
      { text: "thoughts only need to appear sparsely in the most relevant positions of a trajectory", section: "2" },
    ],
  },
  {
    id: "action", name: "Action", meaning: "A step that reaches the outside world",
    quotes: [
      { text: "actions allow it to interface with and gather additional information from external sources such as knowledge bases or environments.", section: "Abstract" },
      { text: "ReAct outperforms vanilla action generation models while being competitive with chain-of-thought reasoning", section: "1" },
    ],
  },
  {
    id: "observation", name: "Observation", meaning: "What comes back after an action",
    quotes: [{ text: "extracting important parts from observations", section: "2" }],
  },
  {
    id: "tool", name: "Tool", meaning: "An outside source the agent can query",
    quotes: [
      { text: "by interacting with a Wikipedia API, ReAct is able to retrieve information to support reasoning", section: "3" },
      { text: "interacting with a simple Wikipedia API", section: "Abstract" },
    ],
  },
  {
    id: "hallucination", name: "Hallucination", meaning: "Made-up facts when reasoning is not grounded",
    quotes: [
      { text: "This can lead to issues like fact hallucination and error propagation over the reasoning process", section: "1" },
      { text: "ReAct overcomes prevalent issues of hallucination and error propagation in chain-of-thought reasoning", section: "Abstract" },
      { text: "keep producing hallucinating actions.", section: "2" },
    ],
  },
  {
    id: "trajectory", name: "Trajectory", meaning: "The full record of thought, action, observation steps",
    quotes: [
      { text: "the task-solving trajectory consists of multiple thought-action-observation steps.", section: "2" },
      { text: "Each in-context example is a human trajectory of actions, thoughts, and environment observations to solve a task instance", section: "2" },
    ],
  },
];

export const EDGES = [
  ["thought", "action"],
  ["action", "observation"],
  ["observation", "thought"],
  ["action", "tool"],
  ["tool", "hallucination"],
  ["trajectory", "thought"],
];

export const nextStep = (step, action) => (action === "select" ? 0 : action === "next" ? (step + 1) % NODES.length : step);
