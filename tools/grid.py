import sys
from PIL import Image
names=sys.argv[2:]; ims=[Image.open(f'/tmp/vm-{n}.png') for n in names]
rows=(len(ims)+1)//2; W=Image.new('RGB',(960*2,540*rows))
for i,im in enumerate(ims): W.paste(im,((i%2)*960,(i//2)*540))
W.resize((1440,405*rows)).save(sys.argv[1])
