import array, math, subprocess, sys
text, out = sys.argv[1], sys.argv[2]
subprocess.run(['say', '-v', 'Lekha', '-o', out + '.aiff', text], check=True)
raw = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', out + '.aiff', '-ac', '1', '-ar', '8000',
                      '-af', 'highpass=f=300,equalizer=f=2000:t=q:w=1.0:g=4', '-f', 's16le', '-'],
                     check=True, capture_output=True).stdout
a = array.array('h'); a.frombytes(raw)
d = 6.0
x = [math.tanh(d * s / 32768.0) for s in a]
pk = max(abs(v) for v in x) or 1
o = array.array('h', [int(v / pk * 0.97 * 32767) for v in x])
open(out, 'wb').write(o.tobytes())
print(out, len(o) / 8000.0, 'seconds')
