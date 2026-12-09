// Optional authoring accelerator. The release verifier uses the independent
// pyffish generator.
#include <ctype.h>
#include <stdlib.h>
#include <string.h>

#ifdef _WIN32
#define API extern "C" __declspec(dllexport)
#else
#define API extern "C"
#endif
struct Position {
  char data[90]{};
  int kings[2]{};
  bool red;
};
struct Move {
  int from, to;
};
static int color(char c) { return c >= 'A' && c <= 'Z'; }
static int sq(int x, int y) { return x + 9 * y; }
static bool palace(int x, int y, bool red) {
  return x >= 3 && x <= 5 && (red ? y <= 2 : y >= 7);
}
static Position parse(const char *fen) {
  Position p;
  int x = 0, y = 9;
  for (; *fen && *fen != ' '; ++fen) {
    char c = *fen;
    if (c == '/') {
      --y;
      x = 0;
    } else if (c >= '1' && c <= '9') {
      x += c - '0';
    } else {
      int s = sq(x++, y);
      p.data[s] = c;
      if (tolower(c) == 'k')
        p.kings[color(c)] = s;
    }
  }
  p.red = fen[1] == 'w';
  return p;
}
static void write_square(char *out, int s) {
  out[0] = 'a' + s % 9;
  out[1] = '0' + s / 9;
}
static void serialize(const Position &p, char *out) {
  for (int y = 9; y >= 0; --y) {
    int blanks = 0;
    for (int x = 0; x < 9; ++x) {
      char c = p.data[sq(x, y)];
      if (!c) {
        ++blanks;
        continue;
      }
      if (blanks) {
        *out++ = '0' + blanks;
        blanks = 0;
      }
      *out++ = c;
    }
    if (blanks)
      *out++ = '0' + blanks;
    if (y)
      *out++ = '/';
  }
  *out++ = ' ';
  *out++ = p.red ? 'w' : 'b';
  strcpy(out, " - - 0 1");
}
static int between(const Position &p, int a, int b, int step) {
  int n = 0;
  for (int i = a + step; i != b; i += step)
    if (p.data[i])
      ++n;
  return n;
}
static bool reaches(const Position &p, int a, int b) {
  if (a == b)
    return false;
  char c = p.data[a];
  if (!c)
    return false;
  int x = a % 9, y = a / 9, X = b % 9, Y = b / 9, dx = X - x, dy = Y - y,
      ax = abs(dx), ay = abs(dy);
  bool red = color(c);
  switch (tolower(c)) {
  case 'k':
    if (!dx && p.data[b] && tolower(p.data[b]) == 'k')
      return between(p, a, b, dy > 0 ? 9 : -9) == 0;
    return ax + ay == 1 && palace(X, Y, red);
  case 'a':
    return ax == 1 && ay == 1 && palace(X, Y, red);
  case 'b':
    return ax == 2 && ay == 2 && (red ? Y <= 4 : Y >= 5) &&
           !p.data[sq(x + dx / 2, y + dy / 2)];
  case 'n':
    return (ax == 2 && ay == 1 && !p.data[sq(x + dx / 2, y)]) ||
           (ax == 1 && ay == 2 && !p.data[sq(x, y + dy / 2)]);
  case 'p':
    return (!dx && dy == (red ? 1 : -1)) ||
           (ay == 0 && ax == 1 && (red ? y >= 5 : y <= 4));
  case 'r':
  case 'c':
    if (dx && dy)
      return false;
    return between(p, a, b, dy ? (dy > 0 ? 9 : -9) : (dx > 0 ? 1 : -1)) ==
           (tolower(c) == 'c' && p.data[b] ? 1 : 0);
  }
  return false;
}
static bool in_check(const Position &p, bool red) {
  int king = p.kings[red];
  for (int a = 0; a < 90; ++a) {
    char c = p.data[a];
    if (c && color(c) != red && reaches(p, a, king))
      return true;
  }
  return false;
}
static Position play(const Position &p, Move m) {
  Position t = p;
  char c = t.data[m.from];
  t.data[m.from] = 0;
  t.data[m.to] = c;
  t.red = !p.red;
  if (tolower(c) == 'k')
    t.kings[color(c)] = m.to;
  return t;
}
static int list(const Position &p, Move *moves) {
  int n = 0;
  for (int a = 0; a < 90; ++a) {
    char c = p.data[a];
    if (!c || color(c) != p.red)
      continue;
    for (int b = 0; b < 90; ++b) {
      char dest = p.data[b];
      if (dest && (color(dest) == p.red || tolower(dest) == 'k'))
        continue;
      if (!reaches(p, a, b))
        continue;
      Move m{a, b};
      Position t = play(p, m);
      if (!in_check(t, p.red))
        moves[n++] = m;
    }
  }
  return n;
}
static bool force(const Position &p, int depth) {
  if (depth <= 0 && p.red)
    return false;
  if (depth <= 0 && !in_check(p, false))
    return false;
  Move moves[256];
  int n = list(p, moves);
  if (!n)
    return !p.red && in_check(p, false);
  if (depth <= 0)
    return false;
  if (!p.red) {
    for (int i = 0; i < n; ++i)
      if (!force(play(p, moves[i]), depth - 1))
        return false;
    return true;
  }
  for (int stage = 0; stage < (depth == 1 ? 1 : 2); ++stage)
    for (int i = 0; i < n; ++i) {
      Position t = play(p, moves[i]);
      if (in_check(t, false) != (stage == 0))
        continue;
      if (force(t, depth - 1))
        return true;
    }
  return false;
}
API int legal_text(const char *fen, char *out) {
  Position p = parse(fen);
  Move moves[256];
  int n = list(p, moves);
  for (int i = 0; i < n; ++i) {
    write_square(out + 4 * i, moves[i].from);
    write_square(out + 4 * i + 2, moves[i].to);
  }
  out[4 * n] = 0;
  return n;
}
API int check_text(const char *fen) {
  Position p = parse(fen);
  return in_check(p, p.red);
}
API void step_text(const char *fen, const char *move, char *out) {
  Position p = parse(fen);
  serialize(play(p, {sq(move[0] - 'a', move[1] - '0'),
                     sq(move[2] - 'a', move[3] - '0')}),
            out);
}
API int force_text(const char *fen, int depth) {
  return force(parse(fen), depth);
}
