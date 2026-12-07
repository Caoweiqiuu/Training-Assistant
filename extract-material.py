import io
import sys

kind = sys.argv[1]
data = io.BytesIO(sys.stdin.buffer.read())
parts = []

if kind == "pdf":
    from pypdf import PdfReader
    for index, page in enumerate(PdfReader(data).pages, 1):
        text = (page.extract_text() or "").strip()
        if text:
            parts.append(f"第 {index} 页\n{text}")
elif kind == "docx":
    from docx import Document
    from docx.text.paragraph import Paragraph
    for block in Document(data).iter_inner_content():
        if isinstance(block, Paragraph):
            if block.text.strip():
                parts.append(block.text)
        else:
            parts.extend(" | ".join(cell.text for cell in row.cells)
                         for row in block.rows)
elif kind == "pptx":
    from pptx import Presentation
    from pptx.enum.shapes import MSO_SHAPE_TYPE

    def read_shapes(shapes):
        for shape in shapes:
            if shape.shape_type == MSO_SHAPE_TYPE.GROUP:
                yield from read_shapes(shape.shapes)
            if shape.has_text_frame and shape.text.strip():
                yield shape.text
            if shape.has_table:
                for row in shape.table.rows:
                    yield " | ".join(cell.text for cell in row.cells)

    for index, slide in enumerate(Presentation(data).slides, 1):
        lines = list(read_shapes(slide.shapes))
        if lines:
            parts.append(f"第 {index} 张幻灯片\n" + "\n".join(lines))
elif kind == "xlsx":
    from openpyxl import load_workbook
    workbook = load_workbook(data, read_only=True, data_only=True)
    for sheet in workbook.worksheets:
        lines = []
        sheet.reset_dimensions()
        for index, row in enumerate(sheet.iter_rows(values_only=True), 1):
            if any(value is not None for value in row):
                lines.append(f"第 {index} 行 | " + " | ".join("" if value is None else str(value) for value in row))
        if lines:
            parts.append(f"工作表：{sheet.title}\n" + "\n".join(lines))

sys.stdout.buffer.write("\n\n".join(parts).encode("utf-8"))

