"""Read-only rendering of a physical PDF page, with bounded image dimensions."""
import pymupdf

def render_page(content:bytes,page_number:int,max_edge:int=1550)->bytes:
    with pymupdf.open(stream=content,filetype="pdf") as pdf:
        if not 1<=page_number<=len(pdf): raise ValueError("Page not found.")
        page=pdf[page_number-1]
        edge=max(page.rect.width,page.rect.height)
        if edge<=0:raise ValueError("Invalid page dimensions.")
        scale=min(2.0,max_edge/edge)
        image=page.get_pixmap(matrix=pymupdf.Matrix(scale,scale),colorspace=pymupdf.csRGB,alpha=False)
        return image.tobytes("jpeg",jpg_quality=86)
