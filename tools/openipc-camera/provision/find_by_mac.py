#!/usr/bin/env python3
"""Find the IP on this /24 whose hardware (MAC) address matches, and has the given TCP port open.
Usage: find_by_mac.py MAC PREFIX PORT      prints the IP or nothing."""
import re, socket, subprocess, sys, concurrent.futures as cf

def norm(m):
    return ':'.join('%02x' % int(p, 16) for p in m.strip().lower().split(':'))

def main():
    want, pre, port = norm(sys.argv[1]), sys.argv[2], int(sys.argv[3])
    def chk(i):
        ip = '%s.%d' % (pre, i)
        try: socket.create_connection((ip, port), timeout=0.7).close(); return ip
        except OSError: return None
    with cf.ThreadPoolExecutor(64) as ex:
        hits = [r for r in ex.map(chk, range(1, 255)) if r]
    for ip in hits:
        subprocess.run(['ping', '-c', '1', '-t', '1', ip], capture_output=True)
        out = subprocess.run(['arp', '-n', ip], capture_output=True, text=True).stdout
        m = re.search(r'at ([0-9a-f:]+) ', out)
        if m and norm(m.group(1)) == want:
            print(ip); return

main()
