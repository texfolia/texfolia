Milliseconds per keystroke (median), typing in the middle of each document.

Bundle sizes (minified + gzip): before 4.0 KB, now 6.7 KB

## Bun 1.4.4 (JavaScriptCore)

word count

|                  | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
| ---------------- | --------: | -------------------------: | ---------------------------: | ------------------------: |
| before           |      0.15 |                       0.31 |                          2.1 |                        16 |
| wordEvents(text) |      0.10 |                       0.14 |                          1.5 |                       8.9 |
| ProseDocument    |      0.01 |                       0.01 |                         0.12 |                      0.71 |

spelling words

|                    | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
| ------------------ | --------: | -------------------------: | ---------------------------: | ------------------------: |
| before             |      0.34 |                       0.49 |                          4.5 |                        29 |
| extractWords(text) |      0.17 |                       0.21 |                          2.3 |                        13 |
| ProseDocument      |      0.02 |                       0.02 |                         0.22 |                       1.3 |

extractProse (count)

|                    | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
| ------------------ | --------: | -------------------------: | ---------------------------: | ------------------------: |
| before             |      0.14 |                       0.30 |                          1.8 |                        12 |
| extractProse(text) |      0.09 |                       0.13 |                          1.4 |                       7.3 |

first open (new ProseDocument + words)

|               | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
| ------------- | --------: | -------------------------: | ---------------------------: | ------------------------: |
| ProseDocument |      0.16 |                       0.21 |                          2.3 |                        13 |

## chromium 158.0.8127.18

word count

|                  | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
| ---------------- | --------: | -------------------------: | ---------------------------: | ------------------------: |
| before           |      0.21 |                       0.34 |                          2.4 |                        14 |
| wordEvents(text) |      0.10 |                       0.13 |                          1.4 |                       8.2 |
| ProseDocument    |      0.02 |                       0.01 |                         0.18 |                       1.2 |

spelling words

|                    | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
| ------------------ | --------: | -------------------------: | ---------------------------: | ------------------------: |
| before             |      0.44 |                       0.51 |                          5.7 |                        34 |
| extractWords(text) |      0.13 |                       0.22 |                          2.2 |                        13 |
| ProseDocument      |      0.02 |                       0.02 |                         0.24 |                       1.3 |

extractProse (count)

|                    | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
| ------------------ | --------: | -------------------------: | ---------------------------: | ------------------------: |
| before             |      0.19 |                       0.34 |                          2.3 |                        13 |
| extractProse(text) |      0.09 |                       0.13 |                          1.2 |                       7.2 |

first open (new ProseDocument + words)

|               | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
| ------------- | --------: | -------------------------: | ---------------------------: | ------------------------: |
| ProseDocument |      0.13 |                       0.23 |                          2.3 |                        13 |

## firefox 159.0

word count

|                  | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
| ---------------- | --------: | -------------------------: | ---------------------------: | ------------------------: |
| before           |      0.28 |                       0.38 |                          2.9 |                        14 |
| wordEvents(text) |      0.15 |                       0.20 |                          1.9 |                       9.8 |
| ProseDocument    |      0.02 |                       0.02 |                         0.20 |                       1.2 |

spelling words

|                    | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
| ------------------ | --------: | -------------------------: | ---------------------------: | ------------------------: |
| before             |      0.50 |                       0.53 |                          6.3 |                        34 |
| extractWords(text) |      0.21 |                       0.27 |                          2.3 |                        15 |
| ProseDocument      |      0.03 |                       0.02 |                         0.28 |                       1.9 |

extractProse (count)

|                    | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
| ------------------ | --------: | -------------------------: | ---------------------------: | ------------------------: |
| before             |      0.23 |                       0.34 |                          2.2 |                        13 |
| extractProse(text) |      0.13 |                       0.18 |                          1.4 |                       8.5 |

first open (new ProseDocument + words)

|               | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
| ------------- | --------: | -------------------------: | ---------------------------: | ------------------------: |
| ProseDocument |      0.20 |                       0.27 |                          2.2 |                        14 |

## webkit 27.2

word count

|                  | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
| ---------------- | --------: | -------------------------: | ---------------------------: | ------------------------: |
| before           |      0.11 |                       0.25 |                          1.6 |                        11 |
| wordEvents(text) |      0.08 |                       0.10 |                          1.1 |                       6.3 |
| ProseDocument    |      0.01 |                       0.01 |                         0.09 |                      0.56 |

spelling words

|                    | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
| ------------------ | --------: | -------------------------: | ---------------------------: | ------------------------: |
| before             |      0.24 |                       0.38 |                          3.4 |                        21 |
| extractWords(text) |      0.12 |                       0.17 |                          1.8 |                        11 |
| ProseDocument      |      0.01 |                       0.01 |                         0.16 |                       1.0 |

extractProse (count)

|                    | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
| ------------------ | --------: | -------------------------: | ---------------------------: | ------------------------: |
| before             |      0.11 |                       0.23 |                          1.4 |                       9.0 |
| extractProse(text) |      0.07 |                       0.10 |                          1.0 |                       5.8 |

first open (new ProseDocument + words)

|               | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
| ------------- | --------: | -------------------------: | ---------------------------: | ------------------------: |
| ProseDocument |      0.12 |                       0.17 |                          1.8 |                        11 |
