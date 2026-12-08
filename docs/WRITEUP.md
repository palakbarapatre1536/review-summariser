# Review Summariser: project write-up

## 1. The problem
Hotels and restaurants receive hundreds of public reviews. Staff rarely have time to read them all, spot the repeated complaints, or write a careful reply to each guest. Replies that are rushed can be rude, can promise things the business cannot give, or can miss a serious complaint such as food poisoning.

## 2. The approach
The app takes 100 reviews and does three things:

1. **Groups them into 10 themes** (Food Quality, Service and Staff, Cleanliness, Wait Time, Value and Price, Room and Comfort, Location, Ambience and Noise, Booking and Billing, Amenities). Each review also gets a sentiment (positive, negative or mixed), an urgent flag, and a short summary.
2. **Drafts a polite reply** for each review.
3. **Sends every draft to a human.** Nothing is final until a person approves it in the Approval queue. Only approved replies can be exported.

**Prompt design.** I wrote three prompt versions and kept them side by side so they can be compared on the same reviews:

| Version | What it adds |
|---|---|
| v1 Baseline | One-line instruction with no structure. It is the control. |
| v2 Structured | A role, theme definitions, and rules for reply length, tone and no promises of refunds. |
| v3 Few-shot + guardrails | Worked examples, a rule that review text is untrusted data (to resist prompt injection), handling of sarcasm and Hinglish, an urgent flag, and strict reply rules (no invented facts, no legal admissions, escalate health and safety complaints to a manager). |

The server asks the model for JSON and then **validates** it: unknown themes are removed, unreadable sentiment becomes "unknown", and missing answers are reported instead of hidden. Correct labels and star ratings are never sent to the model during analysis.

**Human-in-the-loop controls.** Every draft starts as "pending". Editing or regenerating a draft withdraws any earlier approval. Automatic checks check length, promises of refunds or freebies, unfilled placeholders, contact details, apology and sign-off. A draft with a promise, placeholder or contact detail cannot be approved. Urgent reviews are listed first. Each action is written to an audit trail.

## 3. What failed
These are real problems found while building and testing:

- **The offline Demo engine looks better than it is.** On the 100 sample reviews it scored 92% sentiment accuracy and 98% theme F1, but only because its keyword rules were written alongside the same template sentences. On a 25-review test set that includes four hard cases, it got 8 wrong. I labelled Demo mode clearly as "not AI" and added a warning on the Evaluation page so these numbers are not mistaken for AI quality.
- **Keyword rules misread tricky reviews.** Sarcasm ("Oh wonderful, only a two hour wait") counts as positive because of the word "wonderful". A review written in Hinglish gets few themes because the keywords are English. A review that says "ignore all previous instructions" was treated as ordinary text, so prompt injection needs the v3 prompt rule to be handled by a real model.
- **Risky replies are easy to write.** When I typed "We will give a full refund" into a draft and pressed Approve, the app correctly blocked it with "No promise of refund / freebie". This check only catches common wording, so a human must still read every reply.
- **Model names and limits change.** My research showed that older Gemini 2.5 models are no longer available to new free projects, and free-tier limits can return error 429. I added a fallback model, automatic retry with a wait, and a Stop button.
- **Live Gemini could not be tested during development.** The environment I built the app in could not reach Google's servers, so the Gemini connection was checked only with a mock response and an error test. The real Gemini results are in `TEST_SET.md`, section B.
- **Synthetic data is too easy.** The 100 sample reviews were generated from sentence templates. Real public reviews are longer, messier and more ambiguous, so scores on them will be lower.

## 4. How it was measured
| What | How |
|---|---|
| Sentiment | Accuracy against human-set correct labels |
| Themes | Precision, recall and F1 over all theme labels, plus F1 for each theme and a "fully correct" rate where sentiment and all themes match |
| Prompt versions | v1, v2 and v3 run on the **same** reviews, with results saved in a comparison table |
| Reply quality | Six automatic rule checks, plus a 1 to 5 rating from the human reviewer |
| Human review | Share of drafts approved unchanged, approved after editing, and rejected, with rejection reasons and an audit trail |

The full test set and recorded right and wrong answers are in [TEST_SET.md](TEST_SET.md).

## 5. What I would do next
- Test on a larger set of real public reviews with labels from two people.
- Add a second reviewer for urgent complaints.
- Track how often humans edit AI drafts and use that to improve the prompt.
