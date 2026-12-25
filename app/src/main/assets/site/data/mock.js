// Mock interview content: interviewer follow-ups, debugging snippets and low-level design
// prompts. Hand-written; the coding drills' test cases are in mock-tests.js (generated).
window.LW_MOCK = {
  // Follow-ups pop up partway through a phase, the way an interviewer interrupts.
  followups: {
    coding: [
      'What is the time and space complexity, and which line does each come from?',
      'What if the input were 100 times larger and did not fit in memory?',
      'What if the data arrived as a stream, one item at a time?',
      'Which edge case worries you most? Walk me through it.',
      'Can you do it with less extra space?',
      'How would you test this before shipping it?',
      'What changes if there are duplicates, or negative values?',
      'Is there a simpler solution that is fast enough for the stated limits?',
    ],
    byPattern: {
      two_ptr: ['What if the array were not sorted?', 'How would you return all pairs, without duplicates?'],
      window: ['What if values could be negative? Does the window still work?', 'How do you know when to shrink the window?'],
      prefix: ['Why does a hash map of prefix sums count every stretch exactly once?', 'What if the question were "at most K" instead of "exactly K"?'],
      hash: ['What happens to your solution with many hash collisions?', 'Could you do it without a hash map if the values were small?'],
      bs: ['Prove your loop terminates. What are lo and hi when it ends?', 'What if the predicate were "last false" instead of "first true"?'],
      bsans: ['Why is the feasibility check monotone in the answer?', 'What is the complexity of one check, and of the whole search?'],
      mstack: ['Why is each element pushed and popped at most once?', 'What changes if you need the nearest taller one to the left as well?'],
      mdeque: ['Why do you pop from the back of the deque?', 'What if the window size changed over time?'],
      heap: ['Why a heap of size k rather than sorting everything?', 'What if the data were spread over 100 machines?'],
      twoheaps: ['How do you keep the two heaps balanced?', 'How would you support removing a reading, for a sliding median?'],
      intervals: ['What if two events happen at the same time: which do you process first, and why?', 'How would you also report when the peak happened?'],
      greedy: ['Why is the greedy choice safe? Can you sketch the exchange argument?', 'Give an input where a different greedy rule fails.'],
      ll: ['Why do the slow and fast pointers have to meet inside a loop?', 'How do you find where the loop starts?'],
      tree: ['What happens on a tree that is a single long chain?', 'Can you do it without recursion?'],
      bst: ['What if the tree were unbalanced?', 'How would you handle duplicate keys?'],
      bfs: ['Why does BFS give the shortest path here, and when would it not?', 'How would you return the path itself, not just its length?'],
      dfs: ['What happens to your recursion depth on a 1000 by 1000 grid?', 'How would you count the size of each island too?'],
      dsu: ['What do path compression and union by size buy you?', 'Could users ever leave a team? What breaks?'],
      topo: ['How do you detect the cycle, and how would you report which services are in it?', 'How would you deploy independent services in parallel?'],
      dijkstra: ['Why does Dijkstra fail with negative weights?', 'Why can you skip stale entries popped from the heap?'],
      backtrack: ['How do you prune branches that cannot succeed?', 'How many results can there be in the worst case?'],
      bitmask: ['Why is 2^n fine for n = 18 but not for n = 40?', 'Could meet-in-the-middle help for larger n?'],
      dp1: ['What is the state, and what is the transition?', 'Can you cut the memory to O(1)?'],
      dp2: ['Can you reduce the table to two rows?', 'How would you recover the actual edits?'],
      lisdp: ['Why sort by end time first?', 'How does binary search find the last compatible slot?'],
      intdp: ['In what order must the table be filled?', 'What is the complexity, and can you improve it?'],
      trie: ['How much memory does the trie use for a million names?', 'How would you return only the top 5 suggestions by popularity?'],
      fenwick: ['Why does i & -i find the next index to update?', 'When would you use a segment tree instead?'],
      strings: ['Why is the naive search O(n·m) in the worst case? Give an input.', 'How would you find several signatures at once?'],
      design: ['Why a hash map plus a doubly linked list, and not just one of them?', 'How would you make it safe to use from several threads?'],
      math: ['What is the state of your digit DP?', 'How would it change for digit sum divisible by 11?'],
      matrix: ['Can you do it in place?', 'What is the complexity in terms of rows and columns?'],
    },
    design: [
      'Traffic just grew 10 times. What breaks first?',
      'A whole region goes down. What do users see?',
      'One key gets 100 times more traffic than the rest. What happens?',
      'Where did you choose consistency over availability, and why there?',
      'What does this cost to run per month, roughly? What would you cut?',
      'What do you monitor, and what pages someone at 3 a.m.?',
      'How do you change the data model without downtime?',
      'A user asks you to delete all their data. How do you do it everywhere?',
      'Where are the single points of failure?',
      'How would you test this before launch?',
      'What is the slowest part of a request, and how would you speed it up?',
      'A bad deploy corrupts data for an hour. How do you recover?',
    ],
    // Matched against the question's focus text.
    designByTopic: [
      ['cache', ['The cache cluster restarts and is empty. What happens to the database?', 'How do you keep the cache consistent with the database?']],
      ['queue|kafka|stream|event', ['A consumer is slow and the queue backs up. What do you do?', 'How do you make processing exactly-once, or close to it?']],
      ['feed|fan-out|follow', ['A celebrity with 100M followers posts. Walk me through it.', 'Push or pull for the feed, and where is the cut-over?']],
      ['pay|ledger|money|wallet', ['The client retries after a timeout. How do you avoid charging twice?', 'Your ledger and the bank disagree. What happens?']],
      ['chat|message|presence', ['How do you deliver messages in order?', 'How does a user with three devices see the same history?']],
      ['search|index|rank', ['How fresh is the index, and how would you make it fresher?', 'How do you rank results, and how do you test a ranking change?']],
      ['storage|file|blob|object|upload', ['How do you upload a 10 GB file over a flaky connection?', 'How do you know no data was lost?']],
      ['rate|limit|throttl', ['How do you rate-limit across 50 servers?', 'What happens when the limiter itself is down?']],
      ['geo|location|map|ride|driver|nearby', ['How do you find drivers within 2 km quickly?', 'What happens at a stadium when 50,000 people request rides at once?']],
      ['video|stream|media', ['How do you serve a viral video to 10M viewers?', 'How do you adapt quality to a slow network?']],
      ['notif|push|email', ['How do you avoid sending the same notification twice?', 'How do you respect quiet hours across time zones?']],
      ['llm|inference|gpu|model|token', ['A request waits for a batch to fill. What do you change?', 'How do you rate-limit fairly when one request is 50 tokens and the next 100,000?']],
      ['url|short', ['How do you stop two users getting the same short code?', 'Analytics must not slow down redirects. How?']],
      ['counter|like|view', ['How do you count likes on a viral post without a hot row?', 'Does the count have to be exact? What if it is off by a few?']],
    ],
    behavioural: [
      'What exactly did you do, as opposed to the team?',
      'Why that and not another option? What did you reject?',
      'What would you do differently now?',
      'How did you know it worked? What was the number?',
      'Who disagreed with you, and how did you handle it?',
      'What was the hardest moment, and what did you do in it?',
      'What did your manager think at the time?',
      'What would have happened if you had done nothing?',
      'What did you learn that you have used since?',
      'How did you decide it was worth your time?',
      'What was the biggest risk, and how did you reduce it?',
      'Tell me more about the person you had to convince.',
    ],
    estimation: [
      'Peak traffic is 5 times the average. What changes in your design?',
      'How many servers does that take, roughly?',
      'Which of these numbers would change the design if it were 10 times bigger?',
      'Where does most of the storage go, and can you shrink it?',
      'How much does the bandwidth cost per month?',
    ],
    deepdive: [
      'And if that fails too?',
      'How would you detect this in production before users notice?',
      'What is the trade-off of your fix?',
      'How would you test that your fix works?',
      'Could this happen in a different part of the system?',
    ],
    practical: [
      'Add the next level now: how much of your code changes?',
      'How would you make this safe to call from several threads?',
      'What tests would you write first?',
      'What happens with very large input?',
      'Where would you add logging, and what would you log?',
    ],
    debug: [
      'How would you have caught this bug with a test?',
      'Are there other bugs in this function?',
      'What input makes the bug show up?',
      'How would you stop this kind of bug happening again?',
    ],
  },

  // Debugging rounds: find the bug, explain it, fix it. `line` is 1-based in `code`.
  debug: [
    { title: 'First element at least x', line: 5, code:
`int firstAtLeast(const vector<int>& a, int x) {
    int lo = 0, hi = a.size();
    while (lo < hi) {
        int mid = (lo + hi) / 2;
        if (a[mid] < x) lo = mid;
        else hi = mid;
    }
    return lo;
}`, bug: 'lo = mid never moves past mid. When hi = lo + 1 and a[lo] < x, the loop runs forever.', fix: 'lo = mid + 1;', expose: 'a = {1, 2}, x = 2.' },
    { title: 'Longest substring with at most k distinct letters', line: 7, code:
`int longestKDistinct(const string& s, int k) {
    unordered_map<char, int> cnt;
    int best = 0, l = 0;
    for (int r = 0; r < (int)s.size(); r++) {
        cnt[s[r]]++;
        while ((int)cnt.size() > k) {
            cnt[s[l]]--;
            l++;
        }
        best = max(best, r - l + 1);
    }
    return best;
}`, bug: 'A letter whose count drops to 0 stays in the map, so cnt.size() never shrinks; l runs past r and reads out of bounds.', fix: 'if (--cnt[s[l]] == 0) cnt.erase(s[l]);', expose: 's = "aab", k = 1.' },
    { title: 'Adjacent duplicates', line: 2, code:
`bool hasAdjacentDuplicate(const vector<int>& a) {
    for (size_t i = 0; i < a.size() - 1; i++)
        if (a[i] == a[i + 1]) return true;
    return false;
}`, bug: 'a.size() is unsigned: for an empty vector, a.size() - 1 wraps to a huge number and the loop reads out of bounds.', fix: 'for (size_t i = 0; i + 1 < a.size(); i++)', expose: 'An empty vector.' },
    { title: 'Flood fill an island', line: 6, code:
`void sink(vector<string>& g, int r, int c) {
    if (r < 0 || c < 0 || r >= (int)g.size() || c >= (int)g[0].size()) return;
    if (g[r][c] != '1') return;
    sink(g, r + 1, c); sink(g, r - 1, c);
    sink(g, r, c + 1); sink(g, r, c - 1);
    g[r][c] = '0';
}`, bug: 'The cell is marked only after recursing, so two neighbouring land cells call each other forever (stack overflow).', fix: "Set g[r][c] = '0' before the recursive calls.", expose: 'Any island of two cells, such as {"11"}.' },
    { title: 'Remove even numbers', line: 3, code:
`void removeEvens(vector<int>& v) {
    for (auto it = v.begin(); it != v.end(); ++it)
        if (*it % 2 == 0) v.erase(it);
}`, bug: 'erase invalidates it, and ++it then skips the element after each one removed (or runs past end).', fix: 'it = v.erase(it) when removing, ++it otherwise; or v.erase(remove_if(...), v.end()).', expose: 'v = {2, 4, 5}.' },
    { title: 'Two sum', line: 6, code:
`vector<int> twoSum(const vector<int>& a, int target) {
    unordered_map<int, int> pos;
    for (int i = 0; i < (int)a.size(); i++) pos[a[i]] = i;
    for (int i = 0; i < (int)a.size(); i++) {
        auto it = pos.find(target - a[i]);
        if (it != pos.end()) return {i, it->second};
    }
    return {};
}`, bug: 'When target - a[i] equals a[i], it can return the same index twice.', fix: 'if (it != pos.end() && it->second != i)', expose: 'a = {3, 2, 4}, target = 6 returns {0, 0}.' },
    { title: 'Range sums with prefix sums', line: 2, code:
`long long rangeSum(const vector<int>& a, int l, int r) {  // up to 1e5 values, each up to 1e9
    vector<int> pre(a.size() + 1, 0);
    for (size_t i = 0; i < a.size(); i++) pre[i + 1] = pre[i] + a[i];
    return pre[r + 1] - pre[l];
}`, bug: 'The prefix sums reach 1e14 but are stored in int, which overflows past about 2.1e9.', fix: 'vector<long long> pre(a.size() + 1, 0);', expose: 'Three values of 1e9.' },
    { title: 'Dijkstra', line: 3, code:
`vector<long long> dijkstra(int n, const vector<vector<pair<int, int>>>& g, int s) {
    vector<long long> d(n, LLONG_MAX);
    priority_queue<pair<long long, int>> pq;
    d[s] = 0; pq.push({0, s});
    while (!pq.empty()) {
        auto [du, u] = pq.top(); pq.pop();
        if (du > d[u]) continue;
        for (auto [v, w] : g[u])
            if (d[u] + w < d[v]) { d[v] = d[u] + w; pq.push({d[v], v}); }
    }
    return d;
}`, bug: 'std::priority_queue is a max-heap, so the farthest node is popped first. Answers end up right, but nodes are relaxed many times: the complexity is no longer O(E log V) and can blow up.', fix: 'priority_queue<pair<long long, int>, vector<pair<long long, int>>, greater<>> pq;', expose: 'A long chain with shortcuts: count the pops.' },
    { title: 'LRU cache get', line: 4, code:
`int get(int key) {
    auto it = pos.find(key);
    if (it == pos.end()) return -1;
    return it->second->second;
}`, bug: 'get does not move the key to the front of the recency list, so a key that is read often can still be evicted.', fix: 'order.splice(order.begin(), order, it->second); before returning.', expose: 'Capacity 2: put 1, put 2, get 1, put 3, then get 1 returns -1.' },
  ],

  // Low-level (object-oriented) design.
  ood: [
    { name: 'Parking lot', focus: 'Spot sizes, assignment strategy, tickets and payment, entry and exit gates, concurrency when two cars take the last spot', followups: ['Add electric charging spots.', 'Two gates assign the last spot at the same moment. What happens?', 'How do you add hourly pricing that changes at night?'] },
    { name: 'Elevator system', focus: 'Elevator, request and controller classes; the scheduling policy; direction and state; how requests from floors and inside cars differ', followups: ['Add an express elevator that skips floors 2 to 20.', 'How do you test the scheduler?', 'One elevator breaks. What changes?'] },
    { name: 'Vending machine', focus: 'States (idle, has money, dispensing), inventory, coins and change, refunds; the state pattern', followups: ['Add card payment.', 'The machine runs out of change. What happens?', 'How do you report stock to a server?'] },
    { name: 'Library checkout', focus: 'Book vs copy, members, loans, holds queue, fines, search; where each rule lives', followups: ['Add e-books with a limit on simultaneous loans.', 'How do you notify the next person in the holds queue?', 'How would you change fine rules per member type?'] },
    { name: 'Movie ticket booking', focus: 'Shows, seats, holds that expire, payment, double-booking under concurrency', followups: ['Two people pick the same seat at the same time.', 'A payment fails after the seat is held. What happens to the hold?', 'Add group bookings that must sit together.'] },
    { name: 'In-memory file system', focus: 'Directory tree, files vs folders (composite pattern), paths, ls, mkdir, read and write, permissions', followups: ['Add symbolic links. What can go wrong?', 'How do you implement move?', 'Add a size limit per folder.'] },
    { name: 'Chess game', focus: 'Board, pieces with move rules, turns, check and checkmate, move history and undo', followups: ['How do you add castling and en passant?', 'How do you implement undo?', 'Add a time control.'] },
    { name: 'Splitting expenses', focus: 'Users, groups, expenses with equal, exact and percentage splits, balances, simplifying debts', followups: ['Add multiple currencies.', 'How do you minimise the number of payments to settle up?', 'An expense is edited after people paid. What happens?'] },
  ],
};
