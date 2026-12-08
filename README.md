# Review Summariser

## Project documents
- [Write-up: problem, approach, what failed, how it was measured](docs/WRITEUP.md)
- [Test set and recorded right and wrong answers](docs/TEST_SET.md)
- [Responsible use](docs/RESPONSIBLE_USE.md)
- [2-minute demo video](https://drive.google.com/file/d/1smt5jqoQxhra96WGRefxDXHZi4srpYsV/view?usp=sharing)

![Dashboard](docs/dashboard.png)


A tool that groups 100 hotel and restaurant reviews into themes and drafts polite replies for human approval.
It demonstrates **prompt design, evaluation and human-in-the-loop**.

## Run it in VS Code
1. Install Python 3.9 or newer (python.org; on Windows tick "Add python.exe to PATH").
2. Unzip, then in VS Code choose File > Open Folder > `review-summariser`.
3. Open a terminal (Terminal > New Terminal) and run `python server.py` (macOS/Linux: `python3 server.py`).
4. Your browser opens http://localhost:8000. No `pip install` is needed.

Shortcuts: double-click `start.bat` (Windows), or press F5 with the Python extension installed.

## Turn on real AI
1. Get a free key at https://aistudio.google.com/apikey
2. Paste it in **Settings**, or copy `.env.example` to `.env`, add the key and restart.
3. Select **Gemini AI** in the sidebar.

**Demo mode** works offline with keyword rules and template replies. It is not AI. Use it to try the interface only.

## Demo script (5 minutes)
1. Dashboard: load the 100 sample reviews.
2. Prompt lab: run v1, v2 and v3 on the same number of reviews (Gemini AI mode).
3. Evaluation: compare F1 and accuracy; read the error analysis.
4. Pick v3, Analyse themes, open Themes.
5. Draft replies; in the Approval queue edit one, regenerate one with feedback, reject one, approve one.
6. Evaluation: show approval and edit rates and the audit trail. Export the CSVs.

Free-tier limits vary. If you hit "429", wait and press the button again (finished work is kept), or use a smaller experiment.

## How it works
| Part | File |
|---|---|
| Python server, Gemini calls, output validation | `server.py` |
| Three prompt versions | `prompts.json` |
| Web interface, checks, metrics | `static/` |
| 100 labelled reviews | `data/reviews.csv` |
| Tests (`python -m unittest discover -s tests`) | `tests/` |

### Prompt design
- v1: zero-shot baseline. v2: role, theme definitions, rules. v3: few-shot examples, prompt-injection defence, sarcasm and Hinglish handling, urgency flag, reply guardrails.
- JSON output is requested, then validated against a fixed list of themes and sentiments.
- Gold labels and star ratings are never sent during analysis.

### Evaluation
- Sentiment accuracy; micro-averaged theme precision, recall and F1; fully-correct rate; per-theme F1; error list.
- Rule checks on replies: length, banned promises, placeholders, contact details, apology, sign-off.
- Human measures: approved unchanged, approved after edit, rejected, 1-5 rating.

### Human-in-the-loop
- Every reply starts as pending. Only approved replies can be exported. Nothing is posted automatically.
- Editing or regenerating withdraws approval. Risky text blocks approval. Urgent reviews are listed first.
- Reviewers can correct gold labels. Actions are recorded in an audit trail.

## About the data (state this honestly in your report)
The 100 bundled reviews are **synthetic**: 96 generated from sentence templates plus 4 hand-written hard cases
(food poisoning, sarcasm, prompt injection, Hinglish), with fictional business names. Template data is easy, so
scores on it will look high. The task asks for **public** reviews, so import a real public dataset
(for example a hotel or restaurant review CSV from Kaggle, subject to its licence) using **Import CSV**, then
label 20-50 of them by clicking each review. Report those results.

## Limitations
Progress is saved in one browser (localStorage). There is no login. Rule checks catch common wording only,
so a human must still read every reply.
