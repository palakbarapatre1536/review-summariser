# Responsible use

## No personal data in prompts
- Only **public** hotel and restaurant reviews should be loaded. The bundled 100 sample reviews are synthetic, with fictional business names and no real people.
- Before importing a real dataset, remove names, phone numbers, email addresses and booking numbers.
- The app sends only the review text, business name and type to the model. It never sends star ratings or the correct labels during analysis.
- The Gemini API key is kept in a `.env` file that is excluded from Git, so it is never uploaded to GitHub.
- The free Gemini tier may let Google use submitted text to improve its products, so private guest data must not be used with it.

## Sources cited
- Review data: 100 synthetic reviews generated for this project (`data/reviews.csv`). If a real dataset is imported, cite its name, link and licence here: `__________`.
- Model: Google Gemini API, model set in `.env` (default `gemini-3.8-flash`, fallback `gemini-3.5-flash-lite`). Documentation: https://ai.google.dev/gemini-api/docs
- Free tier information checked at: https://ai.google.dev/gemini-api/docs/pricing

## Human approval before anything is published
- Every AI reply starts as **pending**. The app never posts or sends anything.
- A person must press **Approve**. Only approved replies can be exported.
- Editing or regenerating a reply withdraws its approval.
- The app blocks approval of replies that promise refunds, discounts or free items, contain placeholders such as [Name], or include phone numbers or email addresses.
- Reviews that mention illness, injury, pests or double charging are flagged **urgent** and shown first, with a note that a manager should handle them personally.
- Every approval, edit, rejection and rejection reason is recorded in an audit trail.

## Known limits
- AI can misread sarcasm, slang and mixed languages. Reviewers should read the original review, not only the draft.
- The automatic checks catch common wording only. They do not replace a human reading the reply.
- Results on synthetic data overstate real-world quality.
- Data is stored in one browser and there is no login, so this is a prototype and not a production system.
