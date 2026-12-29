# Document reading and retrieval

"RAG" (retrieval-augmented generation) means: find the few passages that matter, and give only those to the AI.

## From file to search index

```mermaid
flowchart TD
  U[Upload] --> C{Type, content and size OK?<br/>Not already in the collection?}
  C -- no --> E[Clear error, nothing kept]
  C -- yes --> S[Save under a random name] --> P[Read in a separate process]
  P -- no text --> N[Status: no readable text]
  P --> O[Sections with pages or lines] --> M[Hide passwords and keys]
  M --> K[Passages of about 400 tokens] --> F[Keyword index: free, on this computer]
  K --> G{Consent given, and not keyword-only?}
  G -- yes --> V[Vectors for new passages only]
  G -- no --> R[Ready with keyword search]
  V --> R2[Ready]
```

| Type | Outline comes from | Source reference |
| --- | --- | --- |
| PDF | Bookmarks; else headings such as "Chapter 3"; else groups of 5 pages | Page |
| DOCX | Heading styles; tables become text tables | Heading |
| PPTX | One section per slide, with speaker notes | Slide number |
| Markdown | Headings (not those inside code blocks) | Line |
| TXT | Numbered or "Chapter" headings; else equal parts | Line |
| Source code | Functions and classes | Line |

Upload checks: the file extension, the real content (a renamed file is refused), size, storage per user, and Office files that unpack to an unusual size.

**Passages** follow sections and paragraphs. They are about 400 tokens long, at most about 550, with a small overlap when a section is divided. Token counts here are estimates (about 4 characters each).

**Reading again** compares each passage by its fingerprint. Text that already has a vector is never sent again, even in another collection of the same user. Vectors are never shared between users.

## From question to answer

1. **Search text.** A follow-up such as "And in production?" also uses words of the previous question. "Explain this again" searches the open section instead of the whole material.
2. **Two searches.** Keyword search (FTS5, BM25, word endings ignored) and search by meaning (vectors). The two lists are merged by rank (reciprocal rank fusion).
3. **Budget.** At most 6 passages and about 3,000 tokens.
4. **Prompt.** Rules, passages marked as untrusted data, notes about older messages, the last 4 messages (at most about 800 tokens), the open section's title and the question.
5. **Answer.** The AI returns the answer with `[S1]` marks, a separate part for general knowledge, and how well the material covers the question. Marks for passages that weren't sent are removed.

If search by meaning isn't available (no consent, keyword only, or the provider failed), keyword search is used alone.

The AI can still misread a passage. Open the source numbers to check important statements.
