/**
 * ask state — questions on a pane: pending confirmations raised by
 * `tmuxy pane send -t`, and the questions `tmuxy pane ask` puts.
 *
 * Answering writes a tmux option; moving the highlight is local.
 */

export const askState = {
  on: {
    MOVE_ASK_SELECTION: { actions: 'ask_moveSelection' },
    ANSWER_ASK: { actions: 'ask_answer' },
    ANSWER_QUESTION: { actions: 'ask_answer' },
    ANSWER_VISIBLE_ASKS: { actions: 'ask_answerVisible' },
    ASK_KEY: { actions: 'ask_key' },
  },
} as const;

/** Taken in every state: the delay that arms a question runs through an outage too. */
export const askGlobalEvents = {
  ASK_ARMED: { actions: 'ask_armed' },
} as const;
