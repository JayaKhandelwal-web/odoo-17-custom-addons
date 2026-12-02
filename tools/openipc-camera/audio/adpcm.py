import array, sys
ST=[7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,73,80,88,97,107,118,130,143,157,173,190,209,230,253,279,307,337,371,408,449,494,544,598,658,724,796,876,963,1060,1166,1282,1411,1552,1707,1878,2066,2272,2499,2749,3024,3327,3660,4026,4428,4871,5358,5894,6484,7132,7845,8630,9493,10442,11487,12635,13899,15289,16818,18500,20350,22385,24623,27086,29794,32767]
IX=[-1,-1,-1,-1,2,4,6,8]
def encode(samples):
    pred=0; idx=0; out=bytearray(); nib=[]
    for s in samples:
        step=ST[idx]; diff=s-pred; n=0
        if diff<0: n=8; diff=-diff
        if diff>=step: n|=4; diff-=step
        if diff>=step>>1: n|=2; diff-=step>>1
        if diff>=step>>2: n|=1
        # reconstruct exactly like the decoder
        d=step>>3
        if n&1: d+=step>>2
        if n&2: d+=step>>1
        if n&4: d+=step
        if n&8: d=-d
        pred=max(-32768,min(32767,pred+d)); idx=max(0,min(88,idx+IX[n&7]))
        nib.append(n)
    if len(nib)%2: nib.append(0)
    for i in range(0,len(nib),2): out.append(nib[i]|(nib[i+1]<<4))
    return bytes(out)
def decode(data):
    pred=0; idx=0; o=array.array('h')
    for b in data:
        for n in (b&15,b>>4):
            step=ST[idx]; d=step>>3
            if n&1: d+=step>>2
            if n&2: d+=step>>1
            if n&4: d+=step
            if n&8: d=-d
            pred=max(-32768,min(32767,pred+d)); idx=max(0,min(88,idx+IX[n&7])); o.append(pred)
    return o
if __name__=='__main__':
    import math
    for f in sys.argv[1:]:
        a=array.array('h'); a.frombytes(open(f,'rb').read())
        enc=encode(a); open(f.rsplit('.',1)[0]+'.adpcm','wb').write(enc)
        dec=decode(enc)
        sig=sum(x*x for x in a); err=sum((x-y)**2 for x,y in zip(a,dec))
        print('%-16s %6d -> %6d bytes, SNR %.1f dB' % (f,len(a)*2,len(enc),10*math.log10(sig/max(err,1))))
