Bundle sizes (minified + gzip): TS (current) 4.0 KB, JS optimized 6.4 KB, JS incremental 7.6 KB, WASM 51.1 KB

## Bun 1.4.4 (JavaScriptCore)

WASM startup: {"decode":1.65,"compile":1.58,"instantiate":0.21,"total":3.44}

word count (wordEvents, per keystroke) (ms)

| | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
|---|---:|---:|---:|---:|
| TS (current) | 0.15 | 0.32 | 2.0 | 15 |
| JS optimized | 0.11 | 0.15 | 1.4 | 12 |
| WASM full | 0.09 | 0.10 | 0.97 | 6.7 |
| JS incremental | 0.04 | 0.05 | 0.46 | 3.3 |
| WASM incremental | 0.03 | 0.02 | 0.15 | 0.99 |

spelling words (check mode + decode, per keystroke) (ms)

| | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
|---|---:|---:|---:|---:|
| TS (current) | 0.33 | 0.48 | 4.2 | 26 |
| JS optimized | 0.16 | 0.21 | 2.5 | 14 |
| WASM full | 0.11 | 0.16 | 1.5 | 11 |
| JS incremental | 0.08 | 0.11 | 1.0 | 7.6 |
| WASM incremental | 0.06 | 0.07 | 0.72 | 5.3 |

maskLatexSource (ms)

| | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
|---|---:|---:|---:|---:|
| TS (current) | 0.00 | 0.03 | 0.19 | 0.92 |
| JS optimized | 0.02 | 0.05 | 0.34 | 3.0 |
| WASM full | 0.02 | 0.04 | 0.33 | 3.1 |

## chromium 158.0.8127.18

WASM startup: {"decode":2.3,"compile":0.8,"instantiate":0.1,"total":3.2}

word count (wordEvents, per keystroke) (ms)

| | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
|---|---:|---:|---:|---:|
| TS (current) | 0.20 | 0.37 | 2.4 | 14 |
| JS optimized | 0.11 | 0.14 | 1.4 | 8.8 |
| WASM full | 0.08 | 0.09 | 0.88 | 5.9 |
| JS incremental | 0.03 | 0.04 | 0.40 | 2.8 |
| WASM incremental | 0.04 | 0.03 | 0.21 | 1.5 |

spelling words (check mode + decode, per keystroke) (ms)

| | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
|---|---:|---:|---:|---:|
| TS (current) | 0.42 | 0.57 | 5.4 | 34 |
| JS optimized | 0.15 | 0.20 | 2.2 | 13 |
| WASM full | 0.10 | 0.14 | 1.6 | 11 |
| JS incremental | 0.06 | 0.10 | 1.0 | 7.1 |
| WASM incremental | 0.06 | 0.08 | 0.84 | 5.9 |

maskLatexSource (ms)

| | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
|---|---:|---:|---:|---:|
| TS (current) | 0.01 | 0.03 | 0.22 | 1.5 |
| JS optimized | 0.01 | 0.03 | 0.22 | 1.9 |
| WASM full | 0.03 | 0.05 | 0.45 | 4.2 |

## firefox 159.0

WASM startup: {"decode":1,"compile":2,"instantiate":0,"total":3}

word count (wordEvents, per keystroke) (ms)

| | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
|---|---:|---:|---:|---:|
| TS (current) | 0.28 | 0.36 | 3.0 | 17 |
| JS optimized | 0.14 | 0.19 | 1.9 | 14 |
| WASM full | 0.10 | 0.12 | 1.2 | 8.3 |
| JS incremental | 0.04 | 0.05 | 0.53 | 3.4 |
| WASM incremental | 0.03 | 0.03 | 0.27 | 1.7 |

spelling words (check mode + decode, per keystroke) (ms)

| | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
|---|---:|---:|---:|---:|
| TS (current) | 0.48 | 0.56 | 6.5 | 43 |
| JS optimized | 0.20 | 0.24 | 2.5 | 17 |
| WASM full | 0.13 | 0.20 | 1.8 | 14 |
| JS incremental | 0.10 | 0.11 | 1.2 | 8.3 |
| WASM incremental | 0.07 | 0.09 | 0.91 | 6.8 |

maskLatexSource (ms)

| | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
|---|---:|---:|---:|---:|
| TS (current) | 0.00 | 0.04 | 0.23 | 1.1 |
| JS optimized | 0.02 | 0.07 | 0.44 | 4.1 |
| WASM full | 0.03 | 0.05 | 0.48 | 3.8 |

## webkit 27.2

WASM startup: {"decode":2,"compile":2,"instantiate":0,"total":4}

word count (wordEvents, per keystroke) (ms)

| | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
|---|---:|---:|---:|---:|
| TS (current) | 0.15 | 0.31 | 2.0 | 15 |
| JS optimized | 0.11 | 0.15 | 1.5 | 12 |
| WASM full | 0.07 | 0.09 | 0.97 | 6.8 |
| JS incremental | 0.04 | 0.05 | 0.47 | 3.4 |
| WASM incremental | 0.02 | 0.02 | 0.14 | 0.94 |

spelling words (check mode + decode, per keystroke) (ms)

| | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
|---|---:|---:|---:|---:|
| TS (current) | 0.30 | 0.48 | 4.4 | 25 |
| JS optimized | 0.16 | 0.23 | 2.3 | 15 |
| WASM full | 0.12 | 0.16 | 1.7 | 12 |
| JS incremental | 0.09 | 0.12 | 1.2 | 8.3 |
| WASM incremental | 0.06 | 0.09 | 0.81 | 5.8 |

maskLatexSource (ms)

| | cv (6 KB) | linear_map_chinese (11 KB) | masters_dissertation (93 KB) | phd_dissertation (713 KB) |
|---|---:|---:|---:|---:|
| TS (current) | 0.00 | 0.03 | 0.20 | 0.94 |
| JS optimized | 0.02 | 0.05 | 0.33 | 2.9 |
| WASM full | 0.04 | 0.07 | 0.59 | 4.9 |
