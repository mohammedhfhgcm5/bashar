# -*- coding: utf-8 -*-
"""Generate graduation thesis DOCX — chapters on new pages, abstracts, indexes, screenshots."""

import re
from pathlib import Path

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor


ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "اطروحة_مشروع_التخرج_منصة_توثيق_الأضرار.docx"
SMOKE = ROOT / "tmp" / "ui-smoke"
UML = ROOT / "docs" / "uml"
ML_S = ROOT / "ml" / "runs" / "peccd-yolov8s"
ML_N = ROOT / "ml" / "runs" / "peccd-yolov8n"

AR_FONT = "Simplified Arabic"
LAT_FONT = "Times New Roman"
GREEN = RGBColor(0x1A, 0x3A, 0x2A)
# A run of Latin words (with digits and code punctuation) inside Arabic text keeps its own LTR run.
LATIN = re.compile(
    r"[A-Za-z][A-Za-z0-9._/:@#+&'\-]*"
    r"(?:,?[ ]+(?:\([A-Za-z0-9][^()]*\)|[A-Za-z0-9][A-Za-z0-9._/:@#+&'\-]*))*"
)

FIGURES = []  # (num, caption) collected while building
TABLES = []  # (num, caption)
HEADINGS = []  # (level, title, bookmark)
PREV = {"figures": [], "tables": [], "headings": []}  # from the first pass, used by the indexes
_BOOKMARK_ID = 1

PPR_AFTER_BIDI = ("w:adjustRightInd", "w:snapToGrid", "w:spacing", "w:ind", "w:contextualSpacing",
                  "w:mirrorIndents", "w:suppressOverlap", "w:jc", "w:textDirection", "w:textAlignment",
                  "w:textboxTightWrap", "w:outlineLvl", "w:divId", "w:cnfStyle", "w:rPr", "w:sectPr", "w:pPrChange")


def _el(tag, **attrs):
    e = OxmlElement(tag)
    for k, v in attrs.items():
        e.set(qn("w:" + k), str(v))
    return e


def set_rtl_para(p):
    """Right-to-left paragraph; alignment stays at its start (the right edge) unless set later."""
    pPr = p._element.get_or_add_pPr()
    if pPr.find(qn("w:bidi")) is None:
        pPr.insert_element_before(_el("w:bidi"), *PPR_AFTER_BIDI)


def set_ltr_para(p):
    """Explicit left-to-right paragraph (the Normal style defaults to RTL)."""
    pPr = p._element.get_or_add_pPr()
    pPr.insert_element_before(_el("w:bidi", val=0), *PPR_AFTER_BIDI)


def style_run(run, size=14, bold=False, italic=False, english=False):
    """Rebuild the run properties in schema order with both Latin and complex-script fonts and sizes.

    Arabic text is a complex script in Word: its font, size and bold come from rFonts@cs, szCs and bCs,
    so setting only the Latin properties leaves Arabic in the default font and size.
    """
    r = run._r
    old = r.find(qn("w:rPr"))
    if old is not None:
        r.remove(old)
    rPr = OxmlElement("w:rPr")
    rPr.append(_el("w:rFonts", ascii=LAT_FONT, hAnsi=LAT_FONT, cs=AR_FONT, eastAsia=LAT_FONT))
    if bold:
        rPr.append(_el("w:b"))
        rPr.append(_el("w:bCs"))
    if italic:
        rPr.append(_el("w:i"))
        rPr.append(_el("w:iCs"))
    half = int(round(size * 2))
    rPr.append(_el("w:sz", val=half))
    rPr.append(_el("w:szCs", val=half))
    if not english:
        rPr.append(_el("w:rtl"))
    rPr.append(_el("w:lang", val="en-US", bidi="ar-SY"))
    r.insert(0, rPr)


def write_runs(p, text, size=14, bold=False, italic=False, color=None, english=False):
    """Add text to a paragraph, splitting Latin segments into LTR runs so mixed lines read correctly."""
    parts = [(text, english)] if english else []
    if not english:
        pos = 0
        for m in LATIN.finditer(text):
            if m.start() > pos:
                parts.append((text[pos:m.start()], False))
            parts.append((m.group(0), True))
            pos = m.end()
        if pos < len(text):
            parts.append((text[pos:], False))
    for chunk, latin in parts:
        run = p.add_run(chunk)
        style_run(run, size=size, bold=bold, italic=italic, english=latin)
        if color is not None:
            run.font.color.rgb = color
    return p


def _next_bookmark_id():
    global _BOOKMARK_ID
    i = _BOOKMARK_ID
    _BOOKMARK_ID += 1
    return i


def add_bookmark(paragraph, name: str):
    """Attach a Word bookmark to a paragraph so PAGEREF can resolve its page."""
    bid = str(_next_bookmark_id())
    start = OxmlElement("w:bookmarkStart")
    start.set(qn("w:id"), bid)
    start.set(qn("w:name"), name)
    end = OxmlElement("w:bookmarkEnd")
    end.set(qn("w:id"), bid)
    paragraph._p.insert(0, start)
    paragraph._p.append(end)


def _append_field(paragraph, instr: str, placeholder="—"):
    """Insert a Word field (PAGE / PAGEREF) into a paragraph."""
    run = paragraph.add_run()
    r = run._r

    begin = OxmlElement("w:fldChar")
    begin.set(qn("w:fldCharType"), "begin")
    r.append(begin)

    instr_run = paragraph.add_run()
    it = OxmlElement("w:instrText")
    it.set(qn("xml:space"), "preserve")
    it.text = f" {instr} "
    instr_run._r.append(it)

    sep_run = paragraph.add_run()
    sep = OxmlElement("w:fldChar")
    sep.set(qn("w:fldCharType"), "separate")
    sep_run._r.append(sep)

    result = paragraph.add_run(placeholder)
    style_run(result, size=12)

    end_run = paragraph.add_run()
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    end_run._r.append(end)


def add_page_field(paragraph):
    _append_field(paragraph, "PAGE", "1")


def add_page_ref_field(paragraph, bookmark: str):
    _append_field(paragraph, f"PAGEREF {bookmark} \\h", "—")


def setup_styles(doc: Document):
    """Document defaults: Arabic complex-script font and size, RTL paragraphs, academic heading colors."""
    normal = doc.styles["Normal"]
    rPr = normal.element.get_or_add_rPr()
    for child in list(rPr):
        rPr.remove(child)
    rPr.append(_el("w:rFonts", ascii=LAT_FONT, hAnsi=LAT_FONT, cs=AR_FONT, eastAsia=LAT_FONT))
    rPr.append(_el("w:sz", val=28))
    rPr.append(_el("w:szCs", val=28))
    rPr.append(_el("w:lang", val="en-US", bidi="ar-SY"))
    pPr = normal.element.get_or_add_pPr()
    if pPr.find(qn("w:bidi")) is None:
        pPr.insert_element_before(_el("w:bidi"), *PPR_AFTER_BIDI)
    for name in ("Heading 1", "Heading 2", "Heading 3"):
        st = doc.styles[name]
        st.font.color.rgb = GREEN
        st.paragraph_format.keep_with_next = True
        st.paragraph_format.space_before = Pt(14 if name != "Heading 3" else 10)
        st.paragraph_format.space_after = Pt(6)


def setup_footer_page_numbers(doc: Document):
    """Centered page number in every section footer."""
    for section in doc.sections:
        footer = section.footer
        footer.is_linked_to_previous = False
        p = footer.paragraphs[0] if footer.paragraphs else footer.add_paragraph()
        p.text = ""
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        run = p.add_run("— ")
        style_run(run, size=12)
        add_page_field(p)
        run2 = p.add_run(" —")
        style_run(run2, size=12)


def _shade_cell(cell, fill_hex: str):
    shading = OxmlElement("w:shd")
    shading.set(qn("w:fill"), fill_hex)
    shading.set(qn("w:val"), "clear")
    cell._tc.get_or_add_tcPr().append(shading)


def _set_cell_margins(cell, top=40, bottom=40, left=60, right=60):
    tc = cell._tc
    tcPr = tc.get_or_add_tcPr()
    tcMar = OxmlElement("w:tcMar")
    for name, val in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        node = OxmlElement(f"w:{name}")
        node.set(qn("w:w"), str(val))
        node.set(qn("w:type"), "dxa")
        tcMar.append(node)
    tcPr.append(tcMar)


def _set_col_width(cell, width_cm: float):
    tc = cell._tc
    tcPr = tc.get_or_add_tcPr()
    tcW = OxmlElement("w:tcW")
    tcW.set(qn("w:w"), str(int(width_cm * 567)))
    tcW.set(qn("w:type"), "dxa")
    tcPr.append(tcW)


def _write_cell_text(cell, text: str, *, bold=False, size=12, center=False, indent_cm=0.0, color=None):
    cell.text = ""
    p = cell.paragraphs[0]
    set_rtl_para(p)
    if center:
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    pf = p.paragraph_format
    pf.space_before = Pt(2)
    pf.space_after = Pt(2)
    if indent_cm:
        pf.right_indent = Cm(indent_cm)
    write_runs(p, text, size=size, bold=bold, color=color)
    return p


def rtl_table(table, header=True):
    """Columns run right to left; the header row repeats on every page."""
    tblPr = table._tbl.tblPr
    tblPr.insert_element_before(
        _el("w:bidiVisual"), "w:tblStyleRowBandSize", "w:tblStyleColBandSize", "w:tblW", "w:jc",
        "w:tblCellSpacing", "w:tblInd", "w:tblBorders", "w:shd", "w:tblLayout", "w:tblCellMar", "w:tblLook")
    if header:
        trPr = table.rows[0]._tr.get_or_add_trPr()
        trPr.append(_el("w:tblHeader"))
    return table


def add_index_table(doc, rows, headers=("م", "العنوان", "الصفحة"), col_widths=(1.2, 13.5, 2.0)):
    """
    Pretty 3-column index table.
    rows: list of (serial, title, bookmark, is_section)
      is_section=True → bold + green tint (chapter/main entry)
    """
    table = doc.add_table(rows=1 + len(rows), cols=3)
    table.style = "Table Grid"
    table.autofit = False
    rtl_table(table)

    header_fill = "1A3A2A"
    section_fill = "E8F0EA"
    alt_fill = "F7F9F7"
    white = "FFFFFF"

    # header
    for i, h in enumerate(headers):
        cell = table.rows[0].cells[i]
        _set_col_width(cell, col_widths[i])
        _shade_cell(cell, header_fill)
        _set_cell_margins(cell)
        _write_cell_text(
            cell,
            h,
            bold=True,
            size=13,
            center=True,
            color=RGBColor(0xFF, 0xFF, 0xFF),
        )

    for r_i, (serial, title, bookmark, is_section) in enumerate(rows):
        row = table.rows[r_i + 1]
        fill = section_fill if is_section else (alt_fill if r_i % 2 else white)

        # serial
        c0 = row.cells[0]
        _set_col_width(c0, col_widths[0])
        _shade_cell(c0, fill)
        _set_cell_margins(c0)
        _write_cell_text(c0, str(serial), bold=is_section, size=11, center=True)

        # title
        c1 = row.cells[1]
        _set_col_width(c1, col_widths[1])
        _shade_cell(c1, fill)
        _set_cell_margins(c1)
        indent = 0.0 if is_section else 0.35
        _write_cell_text(c1, title, bold=is_section, size=12 if is_section else 11, indent_cm=indent)

        # page (PAGEREF)
        c2 = row.cells[2]
        _set_col_width(c2, col_widths[2])
        _shade_cell(c2, fill)
        _set_cell_margins(c2)
        c2.text = ""
        p = c2.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_before = Pt(2)
        p.paragraph_format.space_after = Pt(2)
        add_page_ref_field(p, bookmark)

    doc.add_paragraph()
    return table


def add_para(doc, text, size=14, bold=False, space_after=8, english=False, justify=True, center=False):
    p = doc.add_paragraph()
    if english:
        set_ltr_para(p)
    else:
        set_rtl_para(p)
    if center:
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    elif justify:
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    elif english:
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    pf = p.paragraph_format
    pf.space_after = Pt(space_after)
    pf.line_spacing_rule = WD_LINE_SPACING.ONE_POINT_FIVE
    write_runs(p, text, size=size, bold=bold, english=english)
    return p


def add_heading_rtl(doc, text, level=1, bookmark=None):
    h = doc.add_heading(level=level)
    set_rtl_para(h)
    sizes = {1: 20, 2: 16, 3: 14}
    write_runs(h, text, size=sizes.get(level, 14), bold=True, color=GREEN)
    if bookmark:
        add_bookmark(h, bookmark)
        HEADINGS.append((level, text, bookmark))
    return h


def add_list(doc, items, size=14):
    for item in items:
        p = doc.add_paragraph(style="List Bullet")
        set_rtl_para(p)
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        p.paragraph_format.space_after = Pt(4)
        p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.ONE_POINT_FIVE
        write_runs(p, item, size=size)


def add_caption(doc, text, bookmark=None):
    p = doc.add_paragraph()
    set_rtl_para(p)
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(14)
    write_runs(p, text, size=12, bold=True)
    if bookmark:
        add_bookmark(p, bookmark)
    return p


def add_table(doc, headers, rows, caption, table_id):
    TABLES.append((table_id, caption))
    bm = "bm_tbl_" + table_id.replace(".", "_")
    cap = add_caption(doc, f"جدول {table_id}: {caption}", bookmark=bm)
    cap.paragraph_format.keep_with_next = True
    table = doc.add_table(rows=1 + len(rows), cols=len(headers))
    table.style = "Table Grid"
    rtl_table(table)
    for i, h in enumerate(headers):
        cell = table.rows[0].cells[i]
        _shade_cell(cell, "DCE8E0")
        _write_cell_text(cell, h, bold=True, size=11, center=True)
    for r_i, row in enumerate(rows):
        for c_i, val in enumerate(row):
            cell = table.rows[r_i + 1].cells[c_i]
            if r_i % 2:
                _shade_cell(cell, "F7F9F7")
            _write_cell_text(cell, val, size=11)
    doc.add_paragraph()
    return table


def add_figure(doc, path: Path, fig_id: str, caption: str, width_cm=15.7):
    FIGURES.append((fig_id, caption))
    if path.exists():
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.keep_with_next = True
        run = p.add_run()
        run.add_picture(str(path), width=Cm(width_cm))
    else:
        add_para(doc, f"[الصورة غير موجودة: {path.name}]", bold=True)
    bm = "bm_fig_" + fig_id.replace(".", "_")
    add_caption(doc, f"شكل {fig_id}: {caption}", bookmark=bm)


def landscape_figure(doc, path: Path, fig_id: str, caption: str):
    """A wide diagram on its own landscape page; page numbering continues across the sections."""
    from docx.enum.section import WD_ORIENT, WD_SECTION

    last = doc.sections[-1]
    # Copy the numbers first: the body's section element is reused by the next add_section call.
    w, h = last.page_width, last.page_height
    margins = (last.left_margin, last.right_margin, last.top_margin, last.bottom_margin)
    wide = doc.add_section(WD_SECTION.NEW_PAGE)
    wide.orientation = WD_ORIENT.LANDSCAPE
    wide.page_width, wide.page_height = h, w
    wide.left_margin = wide.right_margin = Cm(2.0)
    wide.top_margin = wide.bottom_margin = Cm(2.0)
    add_figure(doc, path, fig_id, caption, width_cm=25.0)
    back = doc.add_section(WD_SECTION.NEW_PAGE)
    back.orientation = WD_ORIENT.PORTRAIT
    back.page_width, back.page_height = w, h
    back.left_margin, back.right_margin, back.top_margin, back.bottom_margin = margins


def page_break(doc):
    doc.add_page_break()


def chapter_title(doc, text, bookmark=None):
    page_break(doc)
    add_heading_rtl(doc, text, 1, bookmark=bookmark)


def update_fields_in_word(path: Path) -> bool:
    """Ask Microsoft Word to resolve PAGE / PAGEREF fields to real numbers."""
    try:
        import win32com.client  # type: ignore
    except ImportError:
        print("pywin32 not installed — fields will show after Update in Word")
        return False
    word = None
    try:
        word = win32com.client.DispatchEx("Word.Application")
        word.Visible = False
        word.DisplayAlerts = 0
        doc = word.Documents.Open(str(path.resolve()))
        doc.Fields.Update()
        # some Word builds need a second pass for PAGEREF after PAGE
        doc.Repaginate()
        for story in doc.StoryRanges:
            story.Fields.Update()
        doc.Fields.Update()
        doc.Save()
        doc.Close(False)
        print("Word updated page fields in", path.name)
        return True
    except Exception as exc:
        print("Word field update skipped:", exc)
        return False
    finally:
        if word is not None:
            try:
                word.Quit()
            except Exception:
                pass


def build():
    global _BOOKMARK_ID
    FIGURES.clear()
    TABLES.clear()
    HEADINGS.clear()
    _BOOKMARK_ID = 1

    doc = Document()
    for section in doc.sections:
        section.top_margin = Cm(2.5)
        section.bottom_margin = Cm(2.5)
        section.right_margin = Cm(2.8)
        section.left_margin = Cm(2.5)
        section.page_width = Cm(21.0)
        section.page_height = Cm(29.7)
    setup_styles(doc)
    setup_footer_page_numbers(doc)

    # ========== TITLE ==========
    doc.add_paragraph()
    for line, size in (
        ("الجمهورية العربية السورية", 16),
        ("[اسم الجامعة]", 15),
        ("[الكلية — القسم]", 15),
    ):
        add_para(doc, line, size=size, bold=True, center=True, space_after=2)
    for _ in range(2):
        doc.add_paragraph()
    add_para(doc, "مشروع تخرج", size=16, bold=True, center=True)
    add_para(
        doc,
        "منصة توثيق الأضرار العقارية وتقييمها الأولي باستخدام الرؤية الحاسوبية وتقدير كلفة الإصلاح",
        size=22,
        bold=True,
        center=True,
    )
    add_para(doc, "سجل الأضرار — Damage Log", size=15, center=True)
    for _ in range(2):
        doc.add_paragraph()
    add_para(doc, "إعداد الطالبين: [اسم الطالب الأول] — [اسم الطالب الثاني]", size=14, center=True, space_after=4)
    add_para(doc, "بإشراف: [اسم المشرف]", size=14, center=True, space_after=4)
    doc.add_paragraph()
    add_para(doc, "العام الدراسي 2025–2026", size=14, bold=True, center=True)

    # ========== ARABIC ABSTRACT ==========
    page_break(doc)
    add_heading_rtl(doc, "الملخص", 1, bookmark="bm_abstract")
    add_para(
        doc,
        "نقدّم في هذا المشروع منصة ويب متكاملة لتوثيق الأضرار العقارية بعد الكوارث أو الحوادث الموضعية. "
        "صمّمنا المنصة لتكون قناة واحدة تربط المواطن والمقيم بالمشرف ومنظمات الإغاثة: يُنشأ البلاغ بموقع جغرافي "
        "ووصف وصور، ثم يقدّم نموذج كشف أجسام من عائلة YOLOv8 تقييماً أولياً لمستوى الضرر، ويبقى قرار الاعتماد "
        "أو الرفض بيد المشرف البشري. بعد الاعتماد تستطيع المنظمة تسجيل مساعدات مخططة أو قيد التنفيذ أو مسلّمة "
        "وربطها بالبلاغ.",
    )
    add_para(
        doc,
        "أضفنا إلى المنصة فكرة جديدة تنقل البلاغ من وصف عام إلى تقدير قابل للتنفيذ: يمسح المُبلِّغ غرف العقار "
        "بأبعادها وأبوابها ونوافذها، ويقيس كل ضرر ويؤكده، فيطابقه النظام بقواعد إصلاح من كتالوج مواد وأجور ذي "
        "إصدارات، ويحسب حصراً مسعّراً للكميات بأعداد عشرية دقيقة. يحيل النظام ما يمس السلامة الإنشائية إلى مراجعة "
        "هندسية بدل تسعيره، ويعتمد المشرف التقدير مالياً، ثم تُقاس تغطية المساعدات المسلّمة لكلفة الإصلاح.",
    )
    add_para(
        doc,
        "بنينا النظام بهيكلية أحادية المستودع: واجهة React مع Vite وTailwind وLeaflet، وواجهة برمجية NestJS، "
        "وحزمة مشتركة للعقود وتجميع الكشف، وقاعدة PostgreSQL عبر Prisma. يعمل النموذج بصيغة ONNX داخل الخدمة "
        "دون الاعتماد على Python في التشغيل اليومي. اعتمدنا ستة أصناف عيوب ثابتة من مجموعة PECCD، مع تجميع كشف "
        "الصور المتعددة بقاعدة أشد عيب موثوق وعتبة ثقة 0.35.",
    )
    add_para(
        doc,
        "طوّرنا نموذج الرؤية على مراحل: تدريب أولي على PECCD بـ YOLOv8n (mAP@0.5 ≈ 61.8٪)، ثم إثراء بيانات "
        "التدريب من مصادر متعددة متوافقة عبر إعادة تعيين الأصناف دون تغيير مستويات الضرر في المنصة، فارتفع الحجم "
        "إلى 16161 صورة وبلغ الأداء بعد الإثراء على YOLOv8n حوالي 67.3٪ mAP، ثم انتقلنا إلى YOLOv8s فحصلنا على "
        "النتائج النهائية: mAP@0.5 ≈ 77.4٪ وPrecision ≈ 77.4٪ وRecall ≈ 72.0٪. وثّقنا مراحل التطوير والنتائج "
        "والأشكال في الفصل الثالث مع مخطط حالات الاستخدام ومخطط الكيانات والعلاقات ونموذج التقدير، وواجهات "
        "الاستخدام واختبار السيناريوهات في الفصل الرابع.",
    )
    add_para(
        doc,
        "الكلمات المفتاحية: توثيق الأضرار، YOLOv8، ONNX Runtime، PECCD، إثراء البيانات، نظم معلومات جغرافية، "
        "إدارة المساعدات، تقدير كلفة الإصلاح، حصر الكميات، صلاحيات الأدوار، React، NestJS.",
        bold=True,
    )

    # ========== NUMBERED TOC (table + PAGEREF page numbers) ==========
    page_break(doc)
    add_heading_rtl(doc, "فهرس المحتويات", 1, bookmark="bm_toc")
    add_para(doc, "يعرض الجدول التالي أقسام الأطروحة مع رقم الصفحة المقابل لكل بند.", size=12, justify=False)
    # Built from the previous pass, so new sections, figures and tables appear without hand-kept lists.
    toc_rows, main = [], 0
    for level, title, bm in PREV["headings"]:
        if level == 1:
            main += 1
            toc_rows.append((str(main), title.replace("   —   ", " — "), bm, True))
        elif level == 2:
            num, _, rest = title.partition("  ")
            toc_rows.append((num, rest or title, bm, False))
    toc_rows.append((str(main + 1), "Abstract (English)", "bm_abstract_en", True))
    add_index_table(doc, toc_rows)

    fig_index = PREV["figures"]
    tbl_index = PREV["tables"]

    page_break(doc)
    add_heading_rtl(doc, "فهرس الأشكال", 1, bookmark="bm_fig_index")
    add_para(
        doc,
        "قائمة الأشكال الواردة في الفصلين الثالث (نتائج الرؤية) والرابع (واجهات الموقع) مع أرقام صفحاتها.",
        size=12,
        justify=False,
    )
    fig_rows = [
        (f"شكل {num}", cap, "bm_fig_" + num.replace(".", "_"), True)
        for num, cap in fig_index
    ]
    add_index_table(doc, fig_rows, headers=("الرقم", "عنوان الشكل", "الصفحة"), col_widths=(2.2, 12.5, 2.0))

    page_break(doc)
    add_heading_rtl(doc, "فهرس الجداول", 1, bookmark="bm_tbl_index")
    add_para(doc, "قائمة الجداول الواردة في الأطروحة مع أرقام صفحاتها.", size=12, justify=False)
    table_rows = [
        (f"جدول {num}", cap, "bm_tbl_" + num.replace(".", "_"), True)
        for num, cap in tbl_index
    ]
    add_index_table(doc, table_rows, headers=("الرقم", "عنوان الجدول", "الصفحة"), col_widths=(2.2, 12.5, 2.0))

    # ===================== CHAPTER 1 =====================
    chapter_title(doc, "الفصل الأول   —   المقدمة والإطار العام", bookmark="bm_ch1")

    add_heading_rtl(doc, "1.1  المقدمة", 2, bookmark="bm_s1_1")
    add_para(
        doc,
        "تُعدّ مشاريع التخرج ركيزةً أساسية في المسيرة الأكاديمية للطالب الجامعي، إذ تُتيح له فرصة توظيف ما اكتسبه "
        "من معارف ومهارات نظرية في بناء حلول تقنية حقيقية. وفي ظل التطور المتسارع في مجال تقنية المعلومات والرؤية "
        "الحاسوبية، باتت الحاجة ماسّةً إلى منصات رقمية متكاملة تُيسّر توثيق الأضرار العقارية وتنظّم مسارات المراجعة "
        "وتوزيع المساعدات.",
    )
    add_para(
        doc,
        "نقدّم في هذا المشروع منصةً إلكترونيةً شاملةً أسميناها عملياً «سجل الأضرار»، تستهدف تسهيل رفع البلاغات مع "
        "الموقع والصور، وتقديم تقييم أولي بمساعدة نموذج كشف أجسام، ومتابعة مراجعة المشرف، ثم تمكين منظمات الإغاثة "
        "من تسجيل المساعدات على البلاغات المعتمدة. عملنا على المشروع معاً كفريق ثنائي: صمّمنا العقود المشتركة، وبنينا "
        "الواجهة والواجهة البرمجية، وربطنا نموذج الرؤية بمسار البلاغ دون أن يستبدل القرار البشري.",
    )

    add_heading_rtl(doc, "1.2  الهدف من المشروع", 2, bookmark="bm_s1_2")
    add_para(doc, "نهدف من هذا المشروع إلى تحقيق جملة من الغايات الأكاديمية والتقنية:")
    add_list(
        doc,
        [
            "تطوير منصة ويب متكاملة تُنظّم دورة حياة بلاغ الضرر من المسودة حتى الاعتماد أو الرفض.",
            "توفير بيئة موحّدة تربط المواطن/المقيم بالمشرف ومنظمة الإغاثة بصلاحيات واضحة.",
            "أتمتة التقييم الأولي للصور عبر نموذج YOLOv8 يعمل بصيغة ONNX داخل الخادم، مع إبقاء الاعتماد بيد المشرف.",
            "بناء خريطة تفاعلية وإحصاءات تساعد على رؤية التجمع الجغرافي ومستويات الضرر.",
            "تمكين تسجيل المساعدات (غذاء، مأوى، طب، نقد، إعادة إعمار…) وربطها بالبلاغات المعتمدة.",
            "تحويل البلاغ إلى مسح للغرف وقياس للأضرار، وحساب تقدير مسعّر لكلفة الإصلاح يعتمده المشرف مالياً.",
            "قياس تغطية المساعدات المسلّمة لكلفة الإصلاح المعتمدة وللكميات المطلوبة من كل مادة.",
            "اكتساب خبرة عملية مشتركة في بناء تطبيق ويب بمستوى إنتاجي باستخدام تقنيات حديثة.",
        ],
    )

    add_heading_rtl(doc, "1.3  الأدوات المستخدمة", 2, bookmark="bm_s1_3")
    add_para(
        doc,
        "اعتمدنا في هذا المشروع على مجموعة من التقنيات الحديثة في تطوير تطبيقات الويب والرؤية الحاسوبية، "
        "نُلخّصها في الجدول التالي ونفصّل شرح كل منها في الفصل الثاني:",
    )
    add_table(
        doc,
        ["الأداة / التقنية", "الغرض", "الإصدار / الملاحظات"],
        [
            ["Visual Studio Code / Cursor", "محرر الأكواد وبيئة التطوير", "أحدث إصدار"],
            ["Node.js + TypeScript", "تشغيل الخادم والواجهة بلغات مطبَّقة الأنواع", "Node 20+"],
            ["React JS / Vite", "بناء واجهة المستخدم التفاعلية (SPA)", "React 18 / Vite 6"],
            ["Tailwind CSS", "تنسيق وتصميم واجهة المستخدم", "3.x"],
            ["React Router / React Query", "التنقل وإدارة طلبات الـ API", "Router 7 / Query 5"],
            ["Leaflet / React-Leaflet", "الخريطة التفاعلية للبلاغات", "Leaflet 1.9"],
            ["NestJS", "إطار بناء الـ Backend", "11.x"],
            ["PostgreSQL + Docker", "قاعدة البيانات العلاقية", "عبر Compose"],
            ["Prisma ORM", "الـ Schema والتهجير والوصول Type-safe", "6.x"],
            ["JWT + Passport + bcryptjs", "الهوية والجلسات", "—"],
            ["Multer + Sharp", "رفع الصور ومعالجتها", "—"],
            ["YOLOv8 + ONNX Runtime", "تقييم الأضرار من الصور", "yolov8n / ORT 1.30"],
            ["Zod + packages/shared", "العقود المشتركة", "Zod 3.x"],
            ["Jest", "اختبارات الوحدة", "42 اختباراً"],
            ["PostGIS", "الاستعلامات المكانية للخريطة", "PostGIS 3.4"],
            ["IndexedDB", "حفظ المسودة والصور على الجهاز", "واجهة المتصفح"],
            ["Decimal", "الحساب المالي الدقيق للتقدير", "دقة 48 خانة"],
            ["Playwright", "اختبار الواجهة ولقطات الأطروحة", "Chrome"],
        ],
        "الأدوات والتقنيات المستخدمة في المشروع",
        "1.1",
    )

    add_heading_rtl(doc, "1.4  مزايا المشروع", 2, bookmark="bm_s1_4")
    add_para(doc, "تتمتع المنصة بعدد من المزايا التي تميّزها عن الحلول التقليدية المتفرقة:")
    add_list(
        doc,
        [
            "دورة حياة بلاغ صريحة (مسودة ← مُرسَل ← قيد المراجعة ← معتمد / مرفوض) مع رمز مرجع فريد.",
            "تقييم أولي متعدد الصور بنموذج YOLOv8 مع ملخص عربي وثقة وتغطية تقريبية للعيوب.",
            "فصل واضح بين الاقتراح الآلي واعتماد المشرف.",
            "خريطة تفاعلية تعرض البلاغات وفق صلاحية الدور.",
            "نظام أدوار مع سياسة وصول على الخادم لا على الواجهة وحدها.",
            "سجل مراجعة يحفظ الاعتماد والرفض والتعديل.",
            "توزيع مساعدات مرتبط بالبلاغ المعتمد.",
            "واجهة عربية متجاوبة بنظام تصميم موحّد مبنية بـ React / Vite / Tailwind CSS.",
            "معالج بلاغ من سبع خطوات يمسح الغرف ويقيس الأضرار ويعرض كلفة الإصلاح قبل الإرسال.",
            "تقدير كلفة بإصدارات ثابتة وحصر كميات مسعّر وإحالة هندسية لما يمس السلامة.",
            "كتالوج مواد وأجور وقواعد إصلاح بإصدارات لا تُعدَّل، يفسّر كل تقدير سابق بأسعاره.",
        ],
    )

    add_heading_rtl(doc, "1.5  مخطط سير المشروع", 2, bookmark="bm_s1_5")
    add_para(doc, "مرّ عملنا بمراحل تطوير متسلسلة ومترابطة:")
    add_table(
        doc,
        ["المرحلة", "الوصف"],
        [
            [
                "المرحلة الأولى — الأساس",
                "إعداد البيئة (NestJS + Prisma + PostgreSQL)، المصادقة JWT، الأدوار، واجهة الدخول، وبنية المستودع الأحادي.",
            ],
            [
                "المرحلة الثانية — اللب الوظيفي",
                "دورة البلاغ والصور، سياسة الصلاحيات، الخريطة، مراجعة المشرف، المنظمات والمساعدات، والإحصاءات.",
            ],
            [
                "المرحلة الثالثة — الرؤية والتكميل",
                "تدريب/تصدير YOLOv8 على PECCD، تشغيل ONNX، تجميع الكشف، الاختبارات، ولقطات التحقق من الواجهة.",
            ],
            [
                "المرحلة الرابعة — تقدير الإصلاح",
                "مسح الغرف والفتحات، قياس الأضرار، كتالوج المواد والأجور والقواعد، حساب حصر الكميات، الإصدارات "
                "والاعتماد المالي، وتغطية المساعدات.",
            ],
            [
                "المرحلة الخامسة — التصميم والاختبار",
                "إعادة تصميم الواجهة بنظام تصميم موحّد، واختبار سيناريوهات إنشاء البلاغ من البداية للنهاية، "
                "وإصلاح المشكلات المكتشفة، وتشغيل قاعدة بيانات محلية للتطوير.",
            ],
        ],
        "مراحل سير تطوير المشروع",
        "1.2",
    )

    add_para(
        doc,
        "خلاصة الفصل: استعرضنا في هذا الفصل الإطار العام للمشروع: الدافع، الأهداف، المزايا، جدول الأدوات، "
        "ومراحل التنفيذ. يُشكّل هذا الفصل المرجع الأساسي لفهم السياق الذي انطلقنا منه قبل الدخول في تفصيل التقنيات.",
        bold=True,
    )

    # ===================== CHAPTER 2 — EXPANDED =====================
    chapter_title(doc, "الفصل الثاني   —   الأدوات والتقنيات البرمجية", bookmark="bm_ch2")
    add_para(
        doc,
        "نفصّل في هذا الفصل كل أداة وتقنية اعتمدناها: ما هي، لماذا اخترناها، وكيف وظّفناها داخل منصة سجل الأضرار. "
        "الهدف أن يفهم القارئ ليس أسماء المكتبات فحسب، بل دور كل واحدة في حل مشكلة المشروع.",
    )

    add_heading_rtl(doc, "2.1  بيئة التطوير", 2, bookmark="bm_s2_1")

    add_heading_rtl(doc, "2.1.1  Visual Studio Code / Cursor", 3)
    add_para(
        doc,
        "Visual Studio Code محرر أكواد مفتوح المصدر من مايكروسوفت، يدعم الامتدادات وإكمال الأكواد وتكامل Git "
        "وتنقيح البرامج بعدة لغات. استخدمناه مع بيئة Cursor لتسريع التنقل بين ملفات المستودع الأحادي ومراجعة الفروقات. "
        "في عملنا اليومي فتحنا طرفيات متوازية: خادم NestJS، واجهة Vite، وحاوية PostgreSQL، مع الاعتماد على تمييز "
        "TypeScript للأخطاء قبل التشغيل.",
    )
    add_para(
        doc,
        "لماذا اخترناها؟ لأنها خفيفة، واسعة الدعم لمشاريع Node/React، وتناسب العمل الثنائي عبر Git دون فرض بيئة ثقيلة. "
        "وما الذي أنجزناه بها؟ كتابة وحدات الـ API ومكوّنات الواجهة والحزمة المشتركة من مساحة عمل واحدة.",
    )

    add_heading_rtl(doc, "2.1.2  Docker Compose", 3)
    add_para(
        doc,
        "Docker يعزل الخدمات في حاويات، وCompose يشغّل عدة خدمات بملف واحد. اعتمدناه لتشغيل PostgreSQL محلياً "
        "بأمر docker compose up -d، فتجنّبنا اختلاف إصدارات القاعدة بين أجهزتنا ووحّدنا بيانات التطوير والبذر. "
        "هذا الاختيار يقلّل عبارة «يعمل على جهازي» ويجعل إعادة بناء البيئة بعد أي خلل أمراً متوقعاً.",
    )

    add_heading_rtl(doc, "2.1.3  Node.js و TypeScript و npm workspaces", 3)
    add_para(
        doc,
        "Node.js منصة تشغيل JavaScript على الخادم، وTypeScript يضيف أنواعاً ثابتة تقلّل الأخطاء وقت التطوير. "
        "نظمنا المستودع كـ npm workspaces يضم apps/web وapps/api وpackages/shared، بحيث نبني الحزمة المشتركة أولاً "
        "ثم نستوردها في الطرفين. بهذا ضمنّا أن تسميات مستويات الضرر وأصناف العيوب ودالة التجميع واحدة في الواجهة والخادم.",
    )

    add_heading_rtl(doc, "2.1.4  Playwright", 3)
    add_para(
        doc,
        "Playwright مكتبة لقيادة المتصفح برمجياً. استخدمناها لتشغيل سيناريوهات الواجهة كما يفعلها المستخدم: "
        "تسجيل الدخول بكل دور، وتعبئة معالج البلاغ خطوة بخطوة، ورفع الصور وطلب التحليل، ثم التقاط اللقطات "
        "الواردة في الفصل الرابع. بهذا تكون كل لقطة نتيجة تشغيل حقيقي للنظام لا صورة مصمّمة يدوياً.",
    )

    add_heading_rtl(doc, "2.2  تقنيات الواجهة الأمامية (Frontend)", 2, bookmark="bm_s2_2")

    add_heading_rtl(doc, "2.2.1  React JS", 3)
    add_para(
        doc,
        "React مكتبة لبناء واجهات تفاعلية عبر مكوّنات قابلة لإعادة الاستخدام وآلية Virtual DOM. بنينا بها كل الصفحات: "
        "الخريطة، قائمة البلاغات، التفصيل، الإحصاءات، المساعدات، وإدارة المستخدمين والمنظمات. اعتمدنا المكوّنات الوظيفية "
        "والـ Hooks (مثل useState وuseEffect عبر مزود المصادقة) لتقسيم المسؤولية: الغلاف Shell للتنقل، والصفحات للمنطق.",
    )
    add_para(
        doc,
        "اخترنا React لأن نظام الأدوار لدينا يغيّر القوائم والمسارات ديناميكياً، ولأن مكتبات الخرائط والنماذج "
        "(Leaflet، React Hook Form، React Query) تتكامل معها بسهولة. كما أن المجتمع والتوثيق سهّلا عملنا المشترك.",
    )

    add_heading_rtl(doc, "2.2.2  Vite", 3)
    add_para(
        doc,
        "Vite أداة بناء حديثة تعتمد وحدات ES الأصلية في المتصفح أثناء التطوير، مع Hot Module Replacement سريع جداً "
        "مقارنةً بـ Create React App. واجهتنا تعمل على المنفذ 5173 وتتصل بالـ API عبر أصل مضبوط وCORS. "
        "في الإنتاج يبني Vite حزمة محسّنة نخدمها كملفات ثابتة. اخترناه لأن سرعة الحلقة التطويرية كانت حاسمة ونحن نعدّل "
        "الواجهة والخادم معاً.",
    )

    add_heading_rtl(doc, "2.2.3  Tailwind CSS", 3)
    add_para(
        doc,
        "Tailwind إطار CSS بأسلوب Utility-First: نركّب المظهر من فئات صغيرة في JSX بدل ملفات CSS طويلة متفرقة. "
        "صمّمنا به الشريط الجانبي الداكن، منطقة المحتوى الفاتحة، شارات الحالة (مسودة / قيد المراجعة / معتمد)، "
        "وأزرار الاعتماد والرفض. دعم الاتجاه RTL يناسب العربية، ونظام الألوان الموحّد حافظ على اتساق الصفحات بين الأدوار.",
    )

    add_heading_rtl(doc, "2.2.4  React Router", 3)
    add_para(
        doc,
        "React Router يدير مسارات تطبيق الصفحة الواحدة دون إعادة تحميل كاملة. نفّذنا بوابة جلسة Gate تعيد غير المسجّل "
        "إلى /login، وبوابة دور RoleGate تمنع المواطن من صفحات الإدارة وتعيده إلى /map. المسارات تشمل /map و/reports "
        "و/reports/new و/reports/:id و/stats و/aid و/admin/users و/admin/organizations. هذا الفصل بين «الظهور في القائمة» "
        "و«السماح في المسار» يقلّل وصولاً غير مقصود حتى قبل رفض الخادم.",
    )

    add_heading_rtl(doc, "2.2.5  TanStack React Query", 3)
    add_para(
        doc,
        "React Query تدير دورة حياة طلبات الـ API: التخزين المؤقت، إعادة الجلب بعد التركيز على النافذة، وحالات "
        "التحميل والخطأ. استخدمناها لقوائم البلاغات والتقييم والإحصاءات والمساعدات حتى لا نكتب useEffect يدوي لكل صفحة. "
        "بعد إرسال بلاغ أو اعتماد أو تسجيل مساعدة نُبطل الاستعلامات ذات الصلة فتظهر البيانات الجديدة دون ارتباك في الحالة.",
    )

    add_heading_rtl(doc, "2.2.6  React Hook Form و Zod", 3)
    add_para(
        doc,
        "React Hook Form تقلّل إعادة تصيير النماذج الكبيرة (إنشاء بلاغ، مراجعة، تسجيل مساعدة). Zod يصف مخطط التحقق "
        "بقواعد صريحة (بريد، كلمة مرور، تعدادات). ربطناهما عبر @hookform/resolvers، وأعدنا استخدام Zod في الحزمة "
        "المشتركة والخادم قدر الإمكان حتى لا تختلف رسالة الخطأ بين الطرفين. هذا يقلّل بلاغات ناقصة أو بحقول خارج التعدادات.",
    )

    add_heading_rtl(doc, "2.2.7  Leaflet و React-Leaflet", 3)
    add_para(
        doc,
        "Leaflet مكتبة خرائط خفيفة مفتوحة المصدر، وReact-Leaflet تلفّها بمكوّنات React. أضفنا تجميع العلامات "
        "(marker clustering) حتى لا تتراكب النقاط عند الزوم البعيد. بلاط الخريطة من OpenStreetMap. "
        "في صفحة الخريطة يعرض المواطن بلاغاته ضمن الإطار، ويختار موقع العقار بالنقر على الخريطة داخل محرر المسودة. "
        "لماذا Leaflet؟ لأنها كافية لعلامات وتصفية دون تكلفة خرائط تجارية، وتتكامل مع إحداثيات lat/lng المخزّنة في Property.",
    )

    add_heading_rtl(doc, "2.2.8  IndexedDB", 3)
    add_para(
        doc,
        "IndexedDB قاعدة بيانات داخل المتصفح تحفظ كائنات وملفات ثنائية. اعتمدنا عليها في زر «حفظ على هذا الجهاز»: "
        "تُحفظ المسودة كاملة مع الصور الأصلية، فيستطيع المُبلِّغ في موقع ضعيف الاتصال أن يغلق الصفحة ويعود لاحقاً "
        "دون فقدان ما أدخله. تُحذف المسودة المحلية تلقائياً بعد الإرسال الناجح.",
    )

    add_heading_rtl(doc, "2.3  تقنيات الخادم (Backend)", 2, bookmark="bm_s2_3")

    add_heading_rtl(doc, "2.3.1  NestJS", 3)
    add_para(
        doc,
        "NestJS إطار Backend بـ TypeScript على Node.js، ببنية مستلهمة من Angular: Modules وControllers وServices "
        "وحقن تبعيات وتزيينات. نظّمنا العمل في وحدات: Auth، Users، Organizations، Reports، Vision، Aid، Stats، Storage. "
        "كل مسار حساس يمر بحارس JWT ثم حارس أدوار عند الحاجة. اخترنا NestJS لأن تعقيد RBAC ودورة البلاغ يحتاج تنظيماً "
        "أوضح مما يقدّمه Express العاري، ولأن الاختبار وحقن الخدمات أسهل في هذه البنية.",
    )

    add_heading_rtl(doc, "2.3.2  PostgreSQL", 3)
    add_para(
        doc,
        "PostgreSQL نظام قواعد بيانات علاقي موثوق يدعم قيوداً قوية وفهارس وأنواعاً متقدمة. خزّنا فيه المستخدمين، "
        "المنظمات، العقارات بإحداثياتها، البلاغات وحالاتها، الصور الوصفية، تقييم الرؤية، سجل المراجعة، والمساعدات. "
        "وضعنا فهارس على status وdamageLevel و(lat,lng) وreferenceCode لتسريع التصفية والخريطة. اخترناه لجدية القيود "
        "والعلاقات بدل قاعدة وثائقية قد تُضعف تكامل دورة الاعتماد والمساعدة.",
    )

    add_heading_rtl(doc, "2.3.3  Prisma ORM", 3)
    add_para(
        doc,
        "Prisma يوفّر مخططاً تعريفياً schema.prisma، وعميلاً Type-safe، وأداة Migrate للتهجير. عرّفنا التعدادات "
        "(Role، ReportStatus، DamageLevel، AidType، VisionStatus…) والعلاقات بين Report وImage وVisionAssessment. "
        "سهّل علينا البذر التجريبي والتهجير المشترك بين جهازينا. بدل كتابة SQL يدوي لكل عملية، نكتب استعلامات واضحة "
        "مع أمان أنواع يقلّل أخطاء الحقول وقت الترجمة.",
    )

    add_heading_rtl(doc, "2.3.4  JWT و Passport و bcryptjs", 3)
    add_para(
        doc,
        "المصادقة عندنا على ثلاث طبقات: bcryptjs لتجزئة كلمة المرور عند التسجيل والتحقق عند الدخول؛ JWT لرمز وصول "
        "قصير العمر يحمله العميل؛ Passport-JWT للتحقق من الرمز في الحراس. رموز التحديث تُحفظ كبصمة في RefreshSession "
        "مع تاريخ انتهاء، ويمكن إلغاؤها عند الخروج. ضبطنا CORS على أصل الواجهة مع credentials حتى تعمل الكوكيز/الجلسة "
        "بأمان في التطوير. الهدف: لا كلمات مرور نصية، ولا رمز تحديث قابل للسرقة من قاعدة البيانات كنص صريح.",
    )

    add_heading_rtl(doc, "2.3.5  Multer و Sharp", 3)
    add_para(
        doc,
        "Multer وسيط لرفع الملفات عبر multipart في نقاط نهاية صور البلاغ. Sharp مكتبة معالجة صور عالية الأداء: "
        "نستخدمها لإعادة التحجيم بأسلوب letterbox إلى 640×640 قبل الاستدلال، بما يحافظ على نسبة العرض إلى الارتفاع. "
        "كما فحصنا محتوى الملف (image sniff) حتى لا يُقبل مستند باسم صورة. بهذا نربط مسار التخزين المحلي بمفتاح storageKey "
        "بدون وضع الملف الثنائي داخل صف قاعدة البيانات.",
    )

    add_heading_rtl(doc, "2.3.6  الحزمة المشتركة packages/shared", 3)
    add_para(
        doc,
        "أنشأنا حزمة داخل المستودع تصدّر الأدوار، تسميات المستويات، أصناف عيوب PECCD الستة، ودالة aggregateDamage. "
        "الواجهة تعرض الملخص العربي نفسه الذي يحسبه الخادم عند التقييم. عتبة VISION_MIN_CONFIDENCE = 0.35 موحّدة. "
        "هذا القرار المعماري منع انحرافاً شائعاً في المشاريع الثنائية: نص مختلف أو قاعدة شدة مختلفة بين Frontend وBackend.",
    )

    add_heading_rtl(doc, "2.3.7  Jest", 3)
    add_para(
        doc,
        "Jest إطار اختبارات وحدة. كتبنا اختبارات لتجميع الضرر، وسياسة قراءة/إرسال البلاغ، ومسار التخزين وفحص الصور. "
        "هذه الاختبارات تحمي القواعد الحساسة من الانكسار عند أي تعديل لاحق، وهي جزء من جودة المشروع لا من التجميل.",
    )

    add_heading_rtl(doc, "2.3.8  PostGIS", 3)
    add_para(
        doc,
        "PostGIS امتداد لـ PostgreSQL يضيف أنواعاً ودوالاً جغرافية. تستعمله المنصة لاستعلامات الخريطة حين يكون "
        "متاحاً، وتعود تلقائياً إلى آلية بديلة عند غيابه. في بيئة التطوير نشغّل PostgreSQL مع PostGIS في حاوية "
        "Docker على المنفذ 5433، بينما تبقى قاعدة النشر منفصلة تماماً.",
    )

    add_heading_rtl(doc, "2.3.9  الأعداد العشرية الدقيقة Decimal", 3)
    add_para(
        doc,
        "الأعداد في JavaScript ثنائية بفاصلة عائمة، فيعطي 0.1 + 0.2 القيمة 0.30000000000000004. هذا مقبول في "
        "الرسوم لكنه غير مقبول في كلفة إصلاح ستُعتمد مالياً. لذلك ينفّذ الخادم حساب التقدير بالنوع Decimal بدقة 48 "
        "خانة، ويقرّب كل بند إلى منزلتين بطريقة HALF_UP قبل الجمع، فيطابق الإجمالي ما يحسبه المحاسب يدوياً.",
    )

    add_heading_rtl(doc, "2.4  تقنيات الرؤية الحاسوبية", 2, bookmark="bm_s2_4")

    add_heading_rtl(doc, "2.4.1  YOLOv8 (Ultralytics)", 3)
    add_para(
        doc,
        "YOLOv8 عائلة كاشفات أجسام تعالج الصورة في مرور أمامي واحد وتعيد صنفاً ومستطيلاً محيطاً وثقة. درّبنا أولاً "
        "النسخة الصغيرة YOLOv8n عبر Ultralytics، ثم جرّبنا YOLOv8s لرفع القدرة التمثيلية مع الإبقاء على الاستدلال "
        "اليومي عبر ONNX على الخادم. الأصناف الستة ثابتة: شق عميق، شق بسيط، شق متفرع، تقشر خرسانة، تفتت سطحي، وثقوب — "
        "ولكل صنف شدة مرتبطة في المنتج (من منخفض إلى حرج).",
    )

    add_heading_rtl(doc, "2.4.2  ONNX Runtime", 3)
    add_para(
        doc,
        "بعد التدريب نصدّر الأفضل إلى peccd-yolov8n.onnx. في الإنتاج يحمّل NestJS الملف عبر onnxruntime-node بمزود CPU. "
        "بهذا فصلنا بيئة التدريب Python عن التشغيل اليومي Node. إن غاب الملف تُحفظ حالة UNAVAILABLE؛ وإن فشل الاستدلال "
        "FAILED — دون إسقاط بقية الـ API. اسم النموذج المخزَّن مع التقييم: yolov8n-peccd.",
    )

    add_heading_rtl(doc, "2.4.3  مجموعة بيانات PECCD وإثراء التدريب", 3)
    add_para(
        doc,
        "PECCD مجموعة بيانات عيوب خرسانة ظاهرة (Mayya وآخرون، Mendeley Data، 2025). اعتمدنا ترتيب أصنافها كما هو "
        "مثبّت في الحزمة المشتركة. بدأنا بتدريب على PECCD وحدها (حوالي 1123 صورة بعد التقسيم) فحصلنا تقريباً على "
        "mAP@0.5 ≈ 61.8٪ وPrecision ≈ 71.0٪ وRecall ≈ 56.8٪ باستخدام YOLOv8n. لتحسين الأصناف الضعيفة أثرينا التدريب "
        "ببيانات خارجية متوافقة فقط عبر إعادة تعيين (remap) دون تغيير أصناف المنصة أو مستويات الضرر: DamSegment، "
        "Building Surface Defects، Honeycomb، Prova، Lexo Concrete Defects، Structural Defects، وCICS. بعد التحضير "
        "بلغ التقسيم حوالي 12929 تدريب / 1616 تحقق / 1616 اختبار (المجموع 16161 صورة). بعد الإثراء حقق YOLOv8n "
        "mAP@0.5 ≈ 67.3٪، ثم اعتمدنا YOLOv8s كنموذج نهائي وبلغ mAP@0.5 ≈ 77.4٪ وPrecision ≈ 77.4٪ وRecall ≈ 72.0٪. "
        "المنصة لا تدّعي أن النموذج يغطي الحريق أو الانهيار الكامل أو العيوب غير المرئية؛ هي أداة فرز للعيوب الظاهرة "
        "ضمن هذه الأصناف فقط. التفاصيل والأشكال والجداول الكاملة موثّقة في القسم 3.5 من هذا الفصل.",
    )

    add_heading_rtl(doc, "2.4.4  قاعدة تجميع الضرر", 3)
    add_para(
        doc,
        "بعد كشف كل صور البلاغ: نُسقط ما دون ثقة 0.35، نجمّع العدد وأعلى ثقة لكل صنف، ثم المستوى المقترح هو أعلى شدة "
        "ظهرت (لا المتوسط). الثقة المعروضة تُشتق من أعلى كشف داعم مع زيادة طفيفة عند اتفاق عدة صور (سقف 0.99). "
        "نسبة التغطية تقريبية على شبكة 64×64 باتحاد الخلايا. النتيجة تظهر في الواجهة كاقتراح يمكن تطبيقه يدوياً على "
        "حقل مستوى الضرر — دون كتابة فوق اختيار المبلّغ تلقائياً عند الإنشاء.",
    )

    add_heading_rtl(doc, "2.5  متصفحات الويب وتقنيات العرض", 2, bookmark="bm_s2_5")
    add_para(
        doc,
        "يعمل تطبيقنا كـ Single Page Application: المتصفح يحمّل HTML/CSS/JS مرة ثم يدير التنقل عبر React Router. "
        "الطلبات إلى /api تُنجز عبر دوال العميل مع إدارة React Query. المتصفحات المستهدفة: Chrome وEdge وFirefox وSafari "
        "الحديثة التي تدعم ES modules وFetch وCanvas/الخرائط.",
    )

    add_para(
        doc,
        "خلاصة الفصل: قدّمنا منظومة تقنية مترابطة — من بيئة التطوير حتى مسار الرؤية — مع تبرير كل اختيار بربطه "
        "بحاجة المنصة (أدوار، صور، خريطة، فرز آلي، مساعدات). التفاصيل العملية للواجهات في الفصل الرابع مع اللقطات المرقّمة.",
        bold=True,
    )

    # ===================== CHAPTER 3 =====================
    chapter_title(doc, "الفصل الثالث   —   متطلبات النظام وتوصيفه", bookmark="bm_ch3")

    add_heading_rtl(doc, "3.1  المتطلبات الوظيفية (Functional Requirements)", 2, bookmark="bm_s3_1")
    add_para(doc, "حددنا المتطلبات وفق الأدوار الفعلية في النظام كما يلي:")

    add_heading_rtl(doc, "3.1.1  متطلبات المُبلِّغ (مواطن / مقيم)", 3)
    add_list(
        doc,
        [
            "إنشاء حساب وتسجيل الدخول والخروج، مع تجديد الجلسة تلقائياً.",
            "إنشاء بلاغ عبر معالج من سبع خطوات: العقار، الغرف والمرافق، الغرف المتضررة، الصور والتحليل، "
            "الأضرار والقياس، تكلفة الإصلاح، المراجعة والإرسال.",
            "تحديد موقع العقار بالنقر على الخريطة أو من موقع الجهاز، وإدخال تفاصيل اختيارية: المحافظة والحي "
            "والمساحة وعدد الطوابق وسنة البناء ونوع الإكساء وسبب الضرر وتاريخه.",
            "إضافة الغرف والمرافق بأبعادها وأبوابها ونوافذها، وتحديد حالة كل غرفة وإمكانية الوصول إليها.",
            "رفع حتى عشر صور، وربط كل صورة بغرفة وعنصر، وطلب تقييم آلي يقترح مستوى الضرر ويكشف العيوب.",
            "تأكيد الأضرار المكتشفة آلياً أو إضافتها يدوياً مع العنصر والشدة وطريقة القياس والكمية.",
            "الاطلاع على تقدير كلفة الإصلاح وحصر المواد والأجور قبل الإرسال.",
            "حفظ المسودة على الجهاز مع الصور أو في الحساب، واستكمالها لاحقاً.",
            "إرسال البلاغ ومتابعة حالته على القائمة والخريطة، وتعديل البلاغ المعاد وإعادة إرساله.",
        ],
    )

    add_heading_rtl(doc, "3.1.2  متطلبات المشرف", 3)
    add_list(
        doc,
        [
            "استعراض كل البلاغات وتصفيتها حسب الحالة والمستوى والنوع والفترة والرمز.",
            "فتح البلاغ المُرسَل للمراجعة، ثم اعتماده أو رفضه مع السبب أو تعديله، مع حفظ كل قرار في سجل المراجعة.",
            "تعديل قياسات التقدير وعمليات الإصلاح والتكاليف العامة مع ذكر السبب، فيُنشأ إصدار تقدير جديد.",
            "الاعتماد المالي لآخر إصدار مكتمل التسعير بعد اعتماد البلاغ.",
            "إدارة كتالوج المواد وأجور العمل وقواعد الإصلاح بإصدارات لا تُعدَّل.",
            "متابعة البلاغات المحالة للمراجعة الهندسية.",
            "إدارة المستخدمين والمنظمات، وعرض الإحصاءات والمساعدات.",
        ],
    )

    add_heading_rtl(doc, "3.1.3  متطلبات المنظمة", 3)
    add_list(
        doc,
        [
            "استعراض البلاغات المعتمدة فقط على القائمة والخريطة.",
            "تسجيل توزيع مساعدة على بلاغ معتمد وتحديث حالته: مخطط، قيد التنفيذ، مُسلَّم، ملغى.",
            "تسجيل القيمة الإجمالية للمساعدة وكميات المواد المقدّمة لحساب تغطيتها لكلفة الإصلاح المعتمدة.",
            "عرض الإحصاءات المتاحة للمنظمة.",
        ],
    )

    add_heading_rtl(doc, "3.2  المتطلبات غير الوظيفية", 2, bookmark="bm_s3_2")
    add_list(
        doc,
        [
            "الأداء: استجابة واجهة مقبولة، واستدلال رؤية لا يُسقط بقية الخدمة.",
            "الأمان: bcryptjs، JWT، بصمات التحديث، وصلاحيات الأدوار على الخادم لا على الواجهة وحدها.",
            "الدقة الحسابية: حساب الكلفة بأعداد عشرية دقيقة وتقريب كل بند لمنزلتين بطريقة HALF_UP.",
            "قابلية التتبع: كل تغيير على الكتالوج أو التقدير إصدار جديد بمنفّذه وتاريخه، ولا يُعدَّل إصدار سابق.",
            "التحقق المزدوج: مخططات Zod نفسها تتحقق من البيانات في الواجهة وفي الخادم.",
            "العمل في ظروف الميدان: حفظ المسودة والصور على الجهاز في IndexedDB.",
            "التوسعية: وحدات NestJS وحزمة shared.",
            "سهولة الاستخدام: واجهة عربية RTL بنظام تصميم موحّد ورسائل خطأ تظهر حيث ينظر المستخدم.",
            "الاعتمادية: حالات UNAVAILABLE/FAILED للرؤية، وإجمالي «غير متاح» بدل رقم ناقص.",
            "التوافق: المتصفحات الحديثة الرئيسية على الحاسب والجوال.",
        ],
    )

    add_heading_rtl(doc, "3.3  توصيف النظام", 2, bookmark="bm_s3_3")
    add_para(
        doc,
        "النظام Client–Server داخل مستودع واحد: واجهة React، وخادم NestJS، وحزمة shared للعقود والحسابات "
        "الهندسية، وقاعدة PostgreSQL، وملف ONNX لنموذج الرؤية.",
    )

    add_heading_rtl(doc, "3.3.1  الأدوار والصلاحيات", 3)
    add_table(
        doc,
        ["الدور", "الصلاحيات والوظائف الرئيسية"],
        [
            [
                "مواطن / مقيم",
                "إنشاء بلاغاته بالمعالج، مسح الغرف وقياس الأضرار، الصور والتقييم الآلي، معاينة الكلفة، المسودات، "
                "الإرسال، ومتابعة بلاغاته على القائمة والخريطة.",
            ],
            [
                "مشرف",
                "كل البلاغات، المراجعة، تعديل التقدير واعتماده مالياً، كتالوج المواد والأجور والقواعد، الإحالات "
                "الهندسية، المستخدمون والمنظمات، الإحصاء، والاطلاع على المساعدات.",
            ],
            [
                "منظمة",
                "البلاغات المعتمدة فقط، إنشاء التوزيعات وتحديثها، تسجيل قيمتها وكمياتها، والإحصاءات.",
            ],
        ],
        "الأدوار والصلاحيات الرئيسية",
        "3.1",
    )

    add_heading_rtl(doc, "3.3.2  بنية قاعدة البيانات", 3)
    add_table(
        doc,
        ["اسم الجدول", "الحقول الرئيسية", "الوصف"],
        [
            ["User", "id, fullName, email, passwordHash, role, organizationId", "المستخدمون والأدوار"],
            ["RefreshSession", "userId, tokenHash, expiresAt", "جلسات التحديث"],
            ["Organization", "name, contactEmail, contactPhone, isActive", "جهات الإغاثة"],
            ["Property", "address, lat, lng, propertyType", "العقار والموقع"],
            ["Report", "referenceCode, status, damageLevel, description", "البلاغ ودورة حياته"],
            ["Image", "reportId, storageKey, mimeType, sizeBytes", "صور البلاغ"],
            ["VisionAssessment", "status, suggestedLevel, confidence, findings", "التقييم الآلي"],
            ["ReviewLog", "action, before, after, note", "سجل المراجعة"],
            ["AidDistribution", "aidType, status, organizationId, reportId", "المساعدات"],
            ["ReportCounter", "year, last", "عداد رمز المرجع"],
            ["CostEstimate", "reportId, version, survey, result, approvedBy, stale", "إصدارات تقدير كلفة الإصلاح"],
            ["RepairRevision", "code, version, entry, actorId", "إصدارات المواد والأجور وقواعد الإصلاح"],
            ["AidAllocation", "aidId, details", "قيمة التوزيع وكمياته لحساب التغطية"],
        ],
        "بنية جداول قاعدة البيانات",
        "3.2",
    )

    add_heading_rtl(doc, "3.3.3  API (Backend Endpoints)", 3)
    add_table(
        doc,
        ["الوحدة", "نقاط النهاية"],
        [
            ["AuthModule", "POST register/login/refresh/logout — GET me"],
            ["UsersModule", "GET/POST /users — PATCH /users/:id"],
            ["OrganizationsModule", "GET/POST /organizations — PATCH /:id"],
            ["ReportsModule", "قائمة، إنشاء مع survey، preview، تعديل، submit، assess، review، images، map"],
            ["RepairModule", "GET catalog, currencies — POST catalog, preview — GET/POST /repairs/:id — "
             "POST /repairs/:id/approve — GET engineering/queue — POST aid/:aidId"],
            ["AidModule", "GET/POST /aid — PATCH /aid/:id"],
            ["StatsModule", "GET /stats/overview"],
            ["Health", "GET /api/health"],
        ],
        "وحدات الـ API ونقاط النهاية",
        "3.3",
    )

    # ---------- 3.4 Use case diagram ----------
    add_heading_rtl(doc, "3.4  مخطط حالات الاستخدام (Use Case Diagram)", 2, bookmark="bm_s3_4")
    add_para(
        doc,
        "يلخّص مخطط حالات الاستخدام في الشكل 3.1 ما يستطيع كل فاعل أن يفعله بالنظام. رسمناه وفق ترميز UML: "
        "الفاعل شكل بشري خارج حدود النظام، وحالة الاستخدام شكل بيضوي داخل المستطيل الذي يمثّل منصة سجل الأضرار، "
        "والخط المتصل يعني أن الفاعل يبدأ الحالة أو يشارك فيها. استخرجنا الفاعلين والحالات من حرّاس الصلاحيات "
        "الفعلية في الخادم (Roles) لا من الواجهة، حتى يطابق المخطط ما يسمح به النظام فعلاً.",
    )
    add_figure(doc, UML / "usecase.png", "3.1", "مخطط حالات الاستخدام لمنصة سجل الأضرار", width_cm=15.7)
    add_heading_rtl(doc, "3.4.1  الفاعلون والتعميم", 3)
    add_para(
        doc,
        "«المستخدم» فاعل مجرّد يمثّل أي حساب مسجّل، ويرث منه المُبلِّغ والمشرف والمنظمة؛ يدل على ذلك سهم التعميم "
        "ذو الرأس المثلث المفرغ. لهذا تظهر حالة «تسجيل الدخول وتجديد الجلسة» مرة واحدة بدل تكرارها لكل دور. "
        "والمُبلِّغ بدوره تعميم للمواطن والمقيم لأن للدورين الصلاحيات نفسها في الإبلاغ. أما نموذج الرؤية YOLOv8 "
        "ففاعل ثانوي من نوع «system»: لا يبدأ أي حالة، بل يستدعيه النظام لتنفيذ «كشف الأضرار آلياً من الصور».",
    )
    add_heading_rtl(doc, "3.4.2  علاقات التضمين والمجموعات", 3)
    add_para(
        doc,
        "يعني السهم المتقطع «include» أن الحالة الأساسية تنفّذ الحالة المضمّنة دائماً. إنشاء البلاغ يتضمن تحديد "
        "الموقع لأنه شرط للانتقال من الخطوة الأولى. تسجيل الأضرار وتعديل التقدير يتضمنان حساب الكلفة لأن الخادم "
        "يعيد الحساب عند كل تغيير. رفع الصور يتضمن الكشف الآلي عند طلب التقييم. وضعنا الحالات المشتركة في العمود "
        "الأوسط حتى يصل إليها أكثر من فاعل؛ فحساب التقدير يخدم المُبلِّغ والمشرف معاً.",
    )
    add_para(
        doc,
        "وزّعنا الحالات على مجموعات تقابل مسؤوليات الأدوار: «البلاغ وتقدير الإصلاح» للمُبلِّغ، و«المراجعة "
        "والإدارة» للمشرف، و«المساعدات والإحصاء» للمنظمة مع مشاركة المشرف في المتابعة والإحصاء. يصف الجدول 3.4 "
        "أهم الحالات بشروطها المسبقة ونتائجها.",
    )
    add_table(
        doc,
        ["حالة الاستخدام", "الفاعل", "الشرط المسبق", "النتيجة"],
        [
            ["إنشاء بلاغ عبر المعالج", "المُبلِّغ", "حساب مسجّل وموقع محدد", "بلاغ «مُرسل» أو «مسودة» برمز RPT-سنة-رقم"],
            ["تسجيل الأضرار وقياسها", "المُبلِّغ", "غرفة حالتها «متضررة»", "ضرر مؤكد بقياس وشدة يدخل في التقدير"],
            ["كشف الأضرار آلياً", "نظام الرؤية", "صورة واحدة على الأقل", "مستوى مقترح وصناديق كشف ونسبة ثقة"],
            ["مراجعة البلاغ", "المشرف", "بلاغ مُرسل", "اعتماد أو رفض مع السبب أو تعديل، وسجل في ReviewLog"],
            ["تعديل التقدير بإصدار جديد", "المشرف", "بلاغ مُرسل أو قيد المراجعة أو معتمد", "إصدار تقدير جديد مع سببه"],
            ["الاعتماد المالي للتقدير", "المشرف", "بلاغ معتمد وتقدير مكتمل التسعير", "تقدير معتمد باسم المعتمد وتاريخه"],
            ["إدارة المواد والأجور والقواعد", "المشرف", "—", "إصدار جديد في الكتالوج دون تعديل السابق"],
            ["تسجيل توزيع مساعدة", "المنظمة", "بلاغ معتمد", "توزيع بحالة «مخطط»"],
            ["تسجيل قيمة المساعدة وتغطيتها", "المنظمة", "توزيع يخص منظمتها", "نسبة تغطية الكلفة والمتبقي من المواد"],
        ],
        "وصف مختصر لحالات الاستخدام الرئيسية",
        "3.4",
    )

    # ---------- 3.5 ERD ----------
    add_heading_rtl(doc, "3.5  مخطط الكيانات والعلاقات (ERD)", 2, bookmark="bm_s3_5")
    add_para(
        doc,
        "يمثّل مخطط الكيانات والعلاقات في الشكل 3.2 البنية الفعلية لقاعدة البيانات كما يعرّفها ملف schema.prisma. "
        "كل مستطيل جدول يضم أسماء الحقول وأنواعها، مع PK للمفتاح الأساسي وFK للمفتاح الأجنبي وUK للحقل الفريد. "
        "تتبع الخطوط ترميز «قدم الغراب»: الخطان العموديان يعنيان «واحد بالضبط»، والدائرة مع الخط «صفر أو واحد»، "
        "والدائرة مع الشوكة «صفر أو أكثر».",
    )
    add_figure(doc, UML / "erd.png", "3.2", "مخطط الكيانات والعلاقات لقاعدة بيانات المنصة", width_cm=15.7)
    add_heading_rtl(doc, "3.5.1  البلاغ وما يرتبط به", 3)
    add_para(
        doc,
        "قلب النموذج جدول Report. يرتبط كل بلاغ بعقار واحد (Property) يحمل العنوان والإحداثيات ونوع العقار، "
        "وبالمستخدم الذي قدّمه، وقد يرتبط بالمشرف الذي راجعه؛ لذلك تظهر بين User وReport علاقتان: مرة كمقدّم "
        "ومرة كمراجع. للبلاغ صور كثيرة (Image)، وتقييم آلي واحد على الأكثر (VisionAssessment) بحقل reportId فريد، "
        "وسجل مراجعة (ReviewLog) يحفظ حالة البلاغ قبل القرار وبعده بصيغة JSON. أما ReportCounter فجدول مستقل "
        "يولّد الرقم التسلسلي لرمز البلاغ لكل سنة داخل معاملة واحدة.",
    )
    add_heading_rtl(doc, "3.5.2  المساعدات وجداول الفكرة الجديدة", 3)
    add_para(
        doc,
        "توظّف المنظمة (Organization) مستخدمين وتنفّذ توزيعات (AidDistribution) على البلاغات. أضفنا AidAllocation "
        "بعلاقة واحد لواحد مع التوزيع، ومفتاحه الأساسي هو نفسه مفتاح التوزيع (PK, FK)، ويحفظ قيمة المساعدة وعملتها "
        "وكميات المواد المقدّمة. ويحفظ CostEstimate إصدارات تقدير الإصلاح لكل بلاغ؛ الزوج (reportId, version) فريد، "
        "وكل إصدار يحمل بيانات المسح كاملة (survey) ونتيجة الحساب (result) وسبب الإصدار ومن اعتمده. أما "
        "RepairRevision فيحفظ كتالوج المواد والأجور وقواعد الإصلاح كإصدارات متتالية لكل رمز؛ الزوج (code, version) "
        "فريد ولا يُحذف إصدار قديم، فيبقى كل تقدير سابق قابلاً للتفسير بالأسعار التي حُسب بها.",
    )
    add_para(
        doc,
        "الخطوط المتقطعة مراجع منطقية: actorId وapprovedBy معرّفات مستخدمين محفوظة كقيم عادية لا كمفاتيح أجنبية، "
        "حتى لا يمنع حذف مستخدم أو تعطيله بقاء سجل التدقيق.",
    )
    add_heading_rtl(doc, "3.5.3  لماذا JSONB لبيانات المسح؟", 3)
    add_para(
        doc,
        "بنية الغرف والأضرار عميقة ومتغيرة: غرف، وفتحات، وأضرار، وقياسات، وصور مرتبطة، وكشف آلي أصلي. وهي تُقرأ "
        "وتُحفظ دائماً كوحدة واحدة مع إصدار التقدير. لذلك حفظناها في عمود JSONB واحد بدل عشرات الجداول، وضمنّا "
        "سلامتها بمخطط Zod مشترك يتحقق منه الخادم قبل الحفظ. يوضح الشكل 3.3 البنية المنطقية لهذه البيانات.",
    )
    landscape_figure(doc, UML / "survey.png", "3.3", "النموذج المنطقي لمسح الغرف وتقدير الإصلاح داخل أعمدة JSONB")
    add_para(
        doc,
        "يجمع Survey معلومات العقار الإضافية والعملة والتكاليف العامة (النقل، إزالة الأنقاض، أخرى)، ويضم غرفاً "
        "(Room) لكل منها أبعادها وفتحاتها (Opening) وأضرارها (Damage). يحفظ الضرر مصدره: يدوي، أو كشف آلي مؤكد، "
        "أو معدّل من المراجع، ويحتفظ بنسخة من الكشف الأصلي دليلاً. يرتبط الضرر بقاعدة إصلاح (RepairRule) لها بنود "
        "(RuleLine) يشير كل منها برمزه إلى سعر مادة أو أجرة (Rate). وينتج الحساب Quote فيه بنود مسعّرة (QuoteLine) "
        "وقائمة بالمعطيات الناقصة وأخرى بالإحالات الهندسية.",
    )

    # ---------- 3.6 The new idea ----------
    add_heading_rtl(doc, "3.6  الفكرة الجديدة: مسح الغرف وتقدير كلفة الإصلاح", 2, bookmark="bm_s3_6")
    add_heading_rtl(doc, "3.6.1  الدافع", 3)
    add_para(
        doc,
        "كان البلاغ في الإصدار الأول يجيب عن سؤال «هل يوجد ضرر وما مستواه؟». لكن الجهة المانحة تسأل سؤالاً آخر: "
        "«كم يكلّف الإصلاح، وما المواد اللازمة؟». مستوى الضرر وحده لا يكفي لتخصيص المساعدة؛ فشقّ بطول متر في "
        "غرفة صغيرة يختلف عن تقشّر يغطي جداراً كاملاً. لذلك أضفنا طبقة جديدة تنقل البلاغ من وصف عام إلى مسح للغرف "
        "وقياس لكل ضرر، ثم تحوّل القياسات إلى حصر كميات مسعّر (Bill of Quantities) قابل للمراجعة والاعتماد، "
        "وتربطه أخيراً بالمساعدات المقدّمة.",
    )
    add_heading_rtl(doc, "3.6.2  هندسة الغرفة", 3)
    add_para(
        doc,
        "يدخل المُبلِّغ طول الغرفة وعرضها وارتفاعها، أو مساحتها مباشرة، مع عدد الأبواب والنوافذ وأبعادها. يحسب "
        "النظام المساحات المرجعية بالمعادلات في الجدول 3.5، والأمثلة لغرفة أبعادها 5 × 4 × 3 م فيها باب 0.9 × 2.1 م "
        "ونافذتان 1.2 × 1.4 م، وهي الغرفة التي اختبرنا بها المعالج.",
    )
    add_table(
        doc,
        ["القيمة", "المعادلة", "المثال"],
        [
            ["مساحة الأرضية والسقف", "الطول × العرض، أو المساحة المدخلة", "5 × 4 = 20 م²"],
            ["المحيط", "ضعف مجموع الطول والعرض", "2 × (5 + 4) = 18 م"],
            ["مساحة الجدران الإجمالية", "المحيط × الارتفاع", "18 × 3 = 54 م²"],
            ["مساحة الفتحات", "مجموع (العدد × العرض × الارتفاع)", "1.89 + 3.36 = 5.25 م²"],
            ["صافي الجدران", "الإجمالية − الفتحات", "54 − 5.25 = 48.75 م²"],
            ["الحجم", "المساحة × الارتفاع", "20 × 3 = 60 م³"],
            ["مساحة جدار واحد", "طوله × الارتفاع − فتحاته المحددة عليه", "الجدار الأول: 5 × 3 = 15 م²"],
        ],
        "معادلات هندسة الغرفة مع مثال محسوب",
        "3.5",
    )
    add_para(
        doc,
        "يمثّل الجداران الأول والثالث الطول، والثاني والرابع العرض. مساحة الجدار الواحد حدّ أعلى لمجموع أضراره؛ "
        "فإن تجاوزته الأضرار المدخلة أحال النظام الحالة إلى مراجعة هندسية بدل أن يسعّر رقماً مستحيلاً.",
    )
    add_heading_rtl(doc, "3.6.3  تسجيل الضرر وقياسه", 3)
    add_para(
        doc,
        "لكل ضرر عنصر (أحد الجدران الأربعة، السقف، الأرضية، الباب، النافذة، العمود، الجسر، التمديدات…) ونوع وشدة "
        "وطريقة قياس: طول × عرض أو مساحة مباشرة (م²)، أو طول (م)، أو حجم (م³)، أو عدد (قطعة). لا يدخل الضرر "
        "الحساب إلا بعد أن يؤكد المستخدم القياس والشدة. ولا تُستعمل مساحة صندوق الكشف أو نسبة الثقة قياساً أبداً؛ "
        "فالكشف الآلي يقترح النوع والشدة والعنصر فقط، والكمية يقيسها إنسان. يقترح حقل «نوع الضرر» أصناف النموذج "
        "وأنواع القواعد الموجودة في الكتالوج، فتقلّ الأخطاء الإملائية التي تمنع المطابقة.",
    )
    add_heading_rtl(doc, "3.6.4  كتالوج المواد والأجور وقواعد الإصلاح", 3)
    add_para(
        doc,
        "يتكون الكتالوج من ثلاثة أنواع من البنود: المادة (رمز، وحدة، سعر، عملة، منطقة، تاريخ سريان، مصدر السعر)، "
        "وأجرة العمل، وقاعدة الإصلاح التي تربط نوع ضرر وعنصراً وشدّات ووحدة قياس بمجموعة بنود، لكل بند معامل "
        "استهلاك لكل وحدة ونسبة هدر. كل حفظ ينشئ إصداراً جديداً للرمز نفسه، ويُختار عند الحساب الإصدار الساري "
        "بتاريخ اليوم مع تفضيل سعر المنطقة على السعر العام.",
    )
    add_para(
        doc,
        "عند المطابقة يجب أن يتطابق النوع والوحدة وأن تشمل القاعدة الشدة المؤكدة ونوع الإكساء إن حُدد. ولأن ترميم "
        "الشق مثلاً لا يختلف بين جدار وآخر، تنطبق القاعدة المكتوبة لأي جدار على الجدران الأربعة، مع تفضيل قاعدة "
        "مكتوبة للجدار نفسه إن وُجدت، ولا تنطبق أبداً على السقف أو الأرضية. إن طابقت الضرر أكثر من قاعدة يختار "
        "المستخدم إحداها، وإن لم تطابقه أي قاعدة يظهر السبب في قائمة النواقص.",
    )
    add_heading_rtl(doc, "3.6.5  خوارزمية الحساب", 3)
    add_para(doc, "يلخّص الشكل 3.4 مراحل تحويل أبعاد الغرفة وقياسات الأضرار إلى إجمالي معتمد وتغطية للمساعدات.")
    add_figure(doc, UML / "cost-flow.png", "3.4", "مراحل حساب تقدير كلفة الإصلاح", width_cm=15.7)
    add_para(
        doc,
        "تكلفة بند المادة = الكمية المؤكدة × معامل الاستهلاك × (1 + نسبة الهدر ÷ 100) × سعر الوحدة؛ وتكلفة بند "
        "الأجرة = كمية العمل × أجرة الوحدة. يُقرَّب كل بند إلى منزلتين بطريقة HALF_UP ثم يُجمع للضرر فالغرفة، ثم "
        "تُجمع المواد والأجور ويُضاف النقل وإزالة الأنقاض والتكاليف الأخرى مرة واحدة. البند المشترك بين أضرار "
        "مجموعة عمل واحدة يُحسب مرة واحدة. لا يحوّل النظام بين العملات؛ كل البنود بعملة التقدير، وإن لم تتوفر "
        "أسعار بالعملة المختارة يختار المعالج تلقائياً العملة التي لها أسعار ويُعلم المستخدم بذلك.",
    )
    add_para(
        doc,
        "حالة النتيجة واحدة من ثلاث: ESTIMATED إذا اكتمل كل شيء، وINCOMPLETE إذا نقص قياس أو سعر أو قاعدة مع قائمة "
        "مفصّلة بما ينقص، وENGINEERING إذا وُجدت إحالة هندسية. في الحالتين الأخيرتين يبقى الإجمالي «غير متاح» "
        "عمداً، لأن رقماً ناقصاً قد يُفهم على أنه الكلفة الكاملة.",
    )
    add_heading_rtl(doc, "3.6.6  السلامة والإحالة الهندسية", 3)
    add_para(
        doc,
        "لا يسعّر النظام ما قد يمس السلامة الإنشائية: الشق العميق، وتقشر الخرسانة، والأضرار على الأعمدة والجسور، "
        "والشدة الحرجة، والأنواع التي تذكر الإنشاء أو الهبوط أو الانهيار أو الأساسات، إضافة إلى القواعد المعلَّمة "
        "بأنها تتطلب مهندساً. تُحال هذه الحالات إلى طابور «الإحالات الهندسية» لدى المشرف. ولا يملك المشرف الإداري "
        "صلاحية إغلاقها باعتماد هندسي؛ فالقرار الإنشائي يبقى لمهندس مختص.",
    )
    add_heading_rtl(doc, "3.6.7  الإصدارات والاعتماد وتغطية المساعدات", 3)
    add_para(
        doc,
        "كل حفظ للتقدير ينشئ إصداراً جديداً لا يُعدَّل، يحمل سببه ومُعدّه. ويُرفض الحفظ إذا بُني على إصدار قديم، "
        "فلا يكتب مستخدم فوق تعديل زميله دون أن يعلم. بعد اعتماد البلاغ يعتمد المشرف آخر إصدار مكتمل التسعير "
        "مالياً، ويعيد الخادم الحساب لحظة الاعتماد؛ فإن تغيّرت الأسعار منذ الحساب يُعلَّم الإصدار بأنه قديم (stale) "
        "ويُطلب حساب جديد بدل اعتماد رقم لم يعد صحيحاً.",
    )
    add_para(
        doc,
        "من جهة المنظمة تُسجَّل قيمة كل توزيع وكميات مواده. يحسب النظام نسبة التغطية من التوزيعات المسلَّمة فقط "
        "وبعملة التقدير نفسها، ويعرض المتبقي من كل مادة في حصر الكميات. وإذا غابت القيمة أو اختلفت العملة تُعرض "
        "الكميات وتُحجب النسبة بدل تخمينها. وترى كل منظمة تغطية توزيعاتها وحدها.",
    )
    add_heading_rtl(doc, "3.6.8  مثال تطبيقي", 3)
    add_para(
        doc,
        "أنشأنا أثناء الاختبار البلاغ RPT-2026-00008 بغرفتين. في «الصالون» (5 × 4 × 3 م) شقّ بسيط على الجدار الأول "
        "طوله 2.5 م بشدة منخفضة أُدخل يدوياً، وفي «المطبخ» تفتّت سطحي في السقف مساحته 3 م² بشدة متوسطة كشفه النموذج "
        "وأكّده المستخدم. يبيّن الجدول 3.6 بنود الحصر كما حسبها الخادم بالدولار.",
    )
    add_table(
        doc,
        ["الضرر", "البند", "الكمية المطلوبة", "مع الهدر", "سعر الوحدة", "الكلفة"],
        [
            ["شق بسيط 2.5 م", "إسمنت (1.5 كغ/م، هدر 5٪)", "3.75 كغ", "3.9375 كغ", "0.15", "0.59"],
            ["شق بسيط 2.5 م", "معجون جدران (0.4 كغ/م، هدر 10٪)", "1 كغ", "1.1 كغ", "0.60", "0.66"],
            ["شق بسيط 2.5 م", "أجرة عامل لكل متر طولي", "2.5 م", "2.5 م", "1.50", "3.75"],
            ["تفتت سطحي 3 م²", "مونة ترميم (12 كغ/م²، هدر 8٪)", "36 كغ", "38.88 كغ", "0.30", "11.66"],
            ["تفتت سطحي 3 م²", "أجرة عامل لكل م²", "3 م²", "3 م²", "2.50", "7.50"],
            ["الإجمالي", "مواد 12.91 + أجور 11.25", "", "", "", "24.16 USD"],
        ],
        "حصر الكميات المسعّر للبلاغ التجريبي RPT-2026-00008",
        "3.6",
    )
    add_para(
        doc,
        "يوضح المثال أثر التقريب لكل بند: كلفة المونة الدقيقة 11.664 تُقرَّب إلى 11.66 قبل الجمع، فيطابق الإجمالي "
        "مجموع الأسطر الظاهرة للمستخدم تماماً. تحققنا من الأرقام يدوياً فطابقت حساب الخادم.",
    )

    add_heading_rtl(doc, "3.7  النتائج المحققة", 2, bookmark="bm_s3_7")
    add_table(
        doc,
        ["المعيار", "النتيجة المحققة"],
        [
            ["وحدات Backend", "مصادقة، مستخدمون، منظمات، بلاغات، رؤية، إصلاح وتقدير، مساعدة، إحصاء، تخزين"],
            ["جداول قاعدة البيانات", "13 جدولاً بعلاقات Prisma، منها 3 جداول للتقدير والتغطية"],
            ["مخطط حالات الاستخدام", "24 حالة استخدام، 6 فاعلين بشريين وفاعل نظام ثانوي"],
            ["صفحات الواجهة الموثّقة بلقطات", "14 لقطة تغطي المواطن والمشرف والمنظمة ومعالج البلاغ"],
            ["الأدوار", "مواطن، مقيم، مشرف، منظمة"],
            ["أصناف الرؤية", "6 أصناف PECCD ثابتة مع تجميع متعدد الصور"],
            ["بيانات التدريب بعد الإثراء", "16161 صورة (12929 تدريب / 1616 تحقق / 1616 اختبار)"],
            ["النموذج النهائي المعتمد", "YOLOv8s → تصدير ONNX للمنصة"],
            ["أداء YOLOv8s النهائي", "mAP@0.5 ≈ 77.4٪ · Precision ≈ 77.4٪ · Recall ≈ 72.0٪"],
            ["الاختبارات الآلية", "42 اختبار Jest ناجحاً، منها اختبارات حساب الكلفة ومطابقة القواعد"],
            ["اختبار الواجهة", "12 سيناريو لإنشاء البلاغ، و10 مشكلات اكتُشفت وأُصلحت"],
            ["المصادقة", "JWT + bcryptjs + RefreshSession + RBAC"],
        ],
        "النتائج الكمية المحققة للمنصة والنموذج",
        "3.7",
    )

    # ---------- 3.8 Vision training narrative + figures ----------
    add_heading_rtl(doc, "3.8  تطوير نموذج الرؤية الحاسوبية ونتائج التدريب", 2, bookmark="bm_s3_8")
    add_para(
        doc,
        "نقدّم في هذا القسم المسار التجريبي الكامل لتطوير كاشف الأضرار: من البيانات الأساسية، مرورًا بإثراء "
        "المصادر الخارجية، وصولًا إلى النموذج النهائي YOLOv8s ونتائج التحقق مع الأشكال التوضيحية. طوال المراحل "
        "حافظنا على ستة أصناف PECCD وعلى مستويات الضرر في المنصة دون تغيير؛ أي بيانات خارجية دخلت التدريب عبر "
        "إعادة تعيين (remap) للأصناف المتوافقة فقط، والقرار النهائي في المنصة بقي بيد المشرف.",
    )

    add_heading_rtl(doc, "3.8.1  مراحل تطوير النموذج", 3)
    add_para(
        doc,
        "مرّ التطوير بأربع مراحل متتابعة. المرحلة الأولى: تدريب أولي على مجموعة PECCD وحدها بنموذج YOLOv8n "
        "لقياس خط الأساس. المرحلة الثانية: إثراء بيانات التدريب من مصادر عامة متخصصة بعيوب الخرسانة والواجهات "
        "مع فلترة الأصناف غير المتوافقة. المرحلة الثالثة: إعادة التدريب على البيانات المدمجة بـ YOLOv8n وقياس "
        "أثر الإثراء. المرحلة الرابعة: الانتقال إلى YOLOv8s (سعة تمثيلية أعلى) على نفس البيانات الموسّعة لمدة "
        "40 حقبة، ثم تصدير أفضل الأوزان إلى ONNX لدمجها في NestJS.",
    )

    add_heading_rtl(doc, "3.8.2  مصادر البيانات وإعادة التعيين", 3)
    add_para(
        doc,
        "بدأنا بـ PECCD (Mayya وآخرون) كمرجع تعريفي للأصناف الستة. ثم دمجنا مصادر إضافية عبر سكربت استيراد "
        "يولّد عيّنات بصيغة YOLO متوافقة مع ترتيب أصنافنا، مع حدود كمية لمنع طغيان صنف واحد (خصوصًا الشقوق العامة). "
        "مجموعة CICS كانت تصنيفًا للمجلدات فحوّلناها إلى صناديق كشف ضعيفة (مربع شبه مركزي) لخدمة الشق المتفرع "
        "والبسيط. الجدول التالي يلخّص المصادر وما أُبقي منها:",
    )
    add_table(
        doc,
        ["المصدر", "الدور في المشروع", "التعيين إلى أصنافنا"],
        [
            ["PECCD", "البيانات الأساسية والتعريف الرسمي للأصناف", "الأصناف الستة كما هي"],
            ["DamSegment", "إثراء التقشر", "spalling → 3"],
            ["Building Surface Defects", "إثراء التقشر على واجهات مباني", "spalling → 3"],
            ["Honeycomb (Roboflow)", "إثراء الثقوب/التجاويف", "honeycomb → holes (5)"],
            ["Prova (Roboflow)", "إثراء scaling وspalling وholes وجزء من الشقوق", "إلى 4 / 3 / 5 / 1"],
            ["Lexo Concrete Defects", "تعزيز scaling وspalling", "Scaling→4 ، Spalling→3"],
            ["Structural Defects", "تعزيز scaling وspalling وvespaio", "إلى 4 / 3 / 5 (+ شق محدود→1)"],
            ["CICS", "تعزيز multi_branched وsimple_crack", "مجلدات التصنيف → صناديق ضعيفة (2 و 1)"],
        ],
        "مصادر بيانات التدريب وإعادة التعيين إلى أصناف PECCD",
        "3.8",
    )
    add_para(
        doc,
        "بعد التحضير النهائي بلغ التقسيم: 12929 صورة تدريب، 1616 تحقق، و1616 اختبار (المجموع 16161). "
        "هذا التوسع هدف إلى معالجة ضعف الأصناف قليلة العينات دون إدخال أصناف جديدة إلى طبقة أعمال المنصة.",
    )

    add_heading_rtl(doc, "3.8.3  نتائج الأداء عبر المراحل", 3)
    add_para(
        doc,
        "يلخّص الجدول التالي تطوّر المقاييس الكلية (mAP@0.5 وPrecision وRecall) عبر التجارب الرئيسية. "
        "يُلاحظ أن الإثراء رفع الاستدعاء (Recall) وقدرة التغطية، وأن الانتقال إلى YOLOv8s حقّق أكبر قفزة "
        "إجمالية على البيانات الموسّعة.",
    )
    add_table(
        doc,
        ["المرحلة", "النموذج", "حجم البيانات (تقريبي)", "mAP@0.5", "Precision", "Recall"],
        [
            ["1) أساس PECCD", "YOLOv8n", "~1123 صورة", "61.8٪", "71.0٪", "56.8٪"],
            ["2–3) بعد الإثراء", "YOLOv8n", "~7k–8k ثم توسّع", "67.3٪", "67.9٪", "66.3٪"],
            ["4) النموذج النهائي", "YOLOv8s", "16161 صورة", "77.4٪", "77.4٪", "72.0٪"],
        ],
        "نتائج الأداء عبر مراحل تطوير النموذج",
        "3.9",
    )
    add_para(
        doc,
        "على مستوى الأصناف في التجربة النهائية (YOLOv8s / best.pt) تحسّنت بقوة أصناف كانت ضعيفة سابقًا مثل "
        "الشق المتفرع والتفتت السطحي، مع بقاء الشق العميق الأصعب نسبيًا لقلة مصادر مطابقة حرفيًا لتعريفه:",
    )
    add_table(
        doc,
        ["الصنف", "Precision", "Recall", "mAP@0.5"],
        [
            ["deep_crack (شق عميق)", "58.3٪", "57.8٪", "55.6٪"],
            ["simple_crack (شق بسيط)", "60.5٪", "46.5٪", "56.7٪"],
            ["multi_branched_crack (شق متفرع)", "84.1٪", "81.6٪", "88.8٪"],
            ["spalling (تقشر)", "85.1٪", "78.6٪", "86.9٪"],
            ["scaling (تفتت سطحي)", "82.8٪", "80.7٪", "84.6٪"],
            ["holes (ثقوب)", "93.6٪", "86.9٪", "91.7٪"],
            ["الكل", "77.4٪", "72.0٪", "77.4٪"],
        ],
        "نتائج YOLOv8s النهائية حسب كل صنف",
        "3.10",
    )

    add_heading_rtl(doc, "3.8.4  أشكال نتائج التدريب (YOLOv8s)", 3)
    add_para(
        doc,
        "الأشكال التالية مأخوذة من مجلد تشغيل التدريب ml/runs/peccd-yolov8s بعد اكتمال 40 حقبة على العتاد المحلي "
        "(RTX 3050). نعرض لكل شكل ماذا يمثّل وكيف يُقرأ في سياق تقييم النموذج.",
    )

    add_para(
        doc,
        "الشكل 3.5 يجمع منحنيات الخسارة ومقاييس التحقق عبر الحقب. انخفاض خسائر الصندوق والتصنيف وتذبذب/تحسّن "
        "mAP يوضح أن التدريب استقر مع استمرار تحسّن طفيف قرب النهاية، وهو ما يبرّر اختيار أفضل نقطة تحقق (best.pt).",
    )
    add_figure(
        doc,
        ML_S / "results.png",
        "3.5",
        "منحنيات التدريب والتحقق لنموذج YOLOv8s (خسارة ومقاييس mAP/Precision/Recall)",
        width_cm=15.0,
    )

    add_para(
        doc,
        "الشكل 3.6 يعرض توزيع التسميات المكانية والأصناف داخل بيانات التدريب بعد الدمج. يساعد على فهم توازن "
        "الأصناف ومواقع الصناديق، ويفسّر جزئيًا تفاوت الأداء بين صنف غني بالعينات وآخر أقل تمثيلًا.",
    )
    add_figure(
        doc,
        ML_S / "labels.jpg",
        "3.6",
        "توزيع تسميات أصناف العيوب الستة في بيانات التدريب المدمجة",
    )

    add_para(
        doc,
        "الشكل 3.7 مصفوفة التباس معيارية: الصفوف تمثل الحقيقة والأعمدة تمثل تنبؤ النموذج. القيم القريبة من "
        "القطر الرئيسي تعني تمييزًا جيدًا للصنف؛ أما الخلط بين أصناف الشقوق فيظهر كقيم خارج القطر، وهو متوقع "
        "بصريًا بسبب تشابه بعض أنماط التشقق.",
    )
    add_figure(
        doc,
        ML_S / "confusion_matrix_normalized.png",
        "3.7",
        "مصفوفة الالتباس المعيارية لنموذج YOLOv8s على مجموعة التحقق",
    )

    add_para(
        doc,
        "الشكل 3.8 منحنى Precision–Recall لكل صنف. المساحة تحت المنحنى ترتبط بـ mAP؛ الأصناف ذات المنحنى الأعلى "
        "(مثل الثقوب والتقشر والشق المتفرع في تجربتنا) تدل على توازن أفضل بين دقة الكشف والاستدعاء.",
    )
    add_figure(
        doc,
        ML_S / "BoxPR_curve.png",
        "3.8",
        "منحنى Precision–Recall للكشف حسب الصنف (YOLOv8s)",
    )

    add_para(
        doc,
        "الشكل 3.9 يوضح منحنى F1 عبر عتبات الثقة. يفيد لاختيار عتبة تشغيل ميدانية لاحقًا؛ في المنصة اعتمدنا "
        "عتبة تجميع 0.35 داخل قاعدة الأعمال مع إبقاء الاعتماد البشري.",
    )
    add_figure(
        doc,
        ML_S / "BoxF1_curve.png",
        "3.9",
        "منحنى F1 للكشف حسب الصنف عبر عتبات الثقة",
    )

    add_para(
        doc,
        "الشكلان 3.6 و3.7 يقارنان بصريًا بين التسميات الحقيقية وتنبؤات النموذج على دفعة من صور التحقق. "
        "هذه المقارنة النوعية تكمل الأرقام: نرى مدى تطابق الصناديق والأصناف في مشاهد واقعية متعددة العيوب.",
    )
    add_figure(
        doc,
        ML_S / "val_batch0_labels.jpg",
        "3.10",
        "عينة من مجموعة التحقق: التسميات الحقيقية (Ground Truth)",
    )
    add_figure(
        doc,
        ML_S / "val_batch0_pred.jpg",
        "3.11",
        "عينة من مجموعة التحقق: تنبؤات نموذج YOLOv8s",
    )

    add_para(
        doc,
        "الشكل 3.12 عيّنة من دفعات التدريب (مع تعزيزات Ultralytics مثل الفسيفساء). يوضح تنوع المشاهد والأصناف "
        "التي يتعلّم منها النموذج أثناء التحسين.",
    )
    add_figure(
        doc,
        ML_S / "train_batch0.jpg",
        "3.12",
        "عينة دفعة تدريب من مسار YOLOv8s مع تعزيزات البيانات",
    )

    add_para(
        doc,
        "بعد اختيار best.pt صدّرنا النموذج إلى ONNX وثبتناه في مسار المنصة ml/weights/peccd-yolov8n.onnx "
        "ليُحمَّل عبر ONNX Runtime داخل NestJS. بذلك اكتمل مسار «تدريب Python → استدلال Node» دون تغيير عقود "
        "الأصناف أو مستويات الضرر في الواجهة.",
    )

    add_para(
        doc,
        "خلاصة الفصل: حلّلنا المتطلبات ووصفنا الأدوار والبيانات والـ API، ثم وثّقنا مسار تطوير نموذج الرؤية "
        "عبر مراحل واضحة وبيانات متعددة ونتائج رقمية وبصرية، مع اعتماد YOLOv8s كنتيجة نهائية للدمج في المنصة.",
        bold=True,
    )

    # ===================== CHAPTER 4 — SCREENSHOTS =====================
    chapter_title(doc, "الفصل الرابع   —   القسم العملي — واجهات الموقع واختبارها", bookmark="bm_ch4")

    add_heading_rtl(doc, "4.1  نظرة عامة على الواجهات", 2, bookmark="bm_s4_1")
    add_para(
        doc,
        "أعدنا تصميم الواجهة كاملة بنظام تصميم موحّد: ألوان دلالية ثابتة (لون أساسي نيلي، وذهبي للتنبيه، "
        "وأحمر للخطر)، وبطاقات بحواف وظلال موحّدة، وحقول وأزرار وشارات من مكوّن واحد مشترك، وشريط جانبي داكن "
        "بأيقونات يميّز الصفحة الحالية. الواجهة عربية من اليمين إلى اليسار بالكامل، وتتكيف مع شاشات الجوال "
        "بقائمة منسدلة.",
    )
    add_para(
        doc,
        "التُقطت اللقطات التالية آلياً بأداة Playwright من تشغيل فعلي للنظام على قاعدة بيانات تجريبية، بعد "
        "تسجيل الدخول بكل دور وتعبئة معالج البلاغ كما يفعل المستخدم. يربط الجدول 4.1 كل شكل بدوره ومساره.",
    )
    add_table(
        doc,
        ["الشكل", "الملف المصدري", "الدور", "المسار / الاستخدام"],
        [
            ["4.1", "01-citizen-reports.png", "مواطن", "/reports — متابعة بلاغاته"],
            ["4.2", "02-citizen-report-detail.png", "مواطن", "/reports/:id — الصور والتقييم والتقدير"],
            ["4.3", "03-wizard-property.png", "مواطن", "/reports/new — الخطوة 1"],
            ["4.4", "04-wizard-rooms.png", "مواطن", "/reports/new — الخطوة 2"],
            ["4.5", "05-wizard-photos-ai.png", "مواطن", "/reports/new — الخطوة 4"],
            ["4.6", "06-wizard-damages.png", "مواطن", "/reports/new — الخطوة 5"],
            ["4.7", "07-wizard-cost.png", "مواطن", "/reports/new — الخطوة 6"],
            ["4.8", "08-citizen-map.png", "مواطن", "/map — العرض الجغرافي"],
            ["4.9", "09-supervisor-reports.png", "مشرف", "/reports — طابور المراجعة"],
            ["4.10", "10-supervisor-review.png", "مشرف", "/reports/:id — القرار"],
            ["4.11", "11-supervisor-estimate.png", "مشرف", "/reports/:id — التقدير"],
            ["4.12", "12-supervisor-catalog.png", "مشرف", "/admin/repairs — الكتالوج"],
            ["4.13", "13-org-aid.png", "منظمة", "/aid — تسجيل توزيع"],
            ["4.14", "14-org-stats.png", "منظمة", "/stats — لوحة الإحصاء"],
        ],
        "ربط لقطات الواجهة بالأدوار والمسارات",
        "4.1",
    )

    add_heading_rtl(doc, "4.2  واجهات دور المواطن", 2, bookmark="bm_s4_2")
    add_heading_rtl(doc, "4.2.1  قائمة البلاغات", 3)
    add_para(
        doc,
        "صفحة البلاغات (الشكل 4.1) نقطة المتابعة اليومية للمواطن. أعلاها شريط تصفية حسب الحالة ومستوى الضرر "
        "ونوع العقار والرمز والفترة، وتحته جدول يعرض رمز البلاغ وعدد صوره والعنوان ومستوى الضرر بشارة ملونة "
        "والحالة. يفتح المواطن أي بلاغ لمتابعة التقييم أو نتيجة المراجعة.",
    )
    add_figure(doc, SMOKE / "01-citizen-reports.png", "4.1", "قائمة البلاغات من حساب المواطن مع التصفية والشارات الملونة", width_cm=15.5)
    add_heading_rtl(doc, "4.2.2  تفاصيل البلاغ", 3)
    add_para(
        doc,
        "تجمع صفحة التفاصيل (الشكل 4.2) معلومات البلاغ، وقسم «اقتراح النموذج» مع زر «تقييم الصور»، والصور مع "
        "صناديق الكشف إن وُجدت، ثم قسم «الغرف وتقديرات الإصلاح» الذي يعرض سجل الإصدارات وتفاصيل العقار وملخص "
        "المساحات والكلفة. التقييم الآلي أداة مساعدة لا تغيّر حالة الاعتماد.",
    )
    add_figure(doc, SMOKE / "02-citizen-report-detail.png", "4.2", "تفاصيل البلاغ: اقتراح النموذج والصور وقسم الغرف وتقديرات الإصلاح", width_cm=15.5)
    add_heading_rtl(doc, "4.2.3  معالج إنشاء البلاغ", 3)
    add_para(
        doc,
        "يقسم المعالج إنشاء البلاغ إلى سبع خطوات يظهر تقدمها في شريط مرقّم أعلى الصفحة، مع شريط أزرار ثابت "
        "أسفلها للتنقل وزر «حفظ على هذا الجهاز» في كل خطوة. لا ينتقل المستخدم إلى الخطوة التالية قبل أن تصح "
        "الحالية، وتظهر رسالة الخطأ في مكان يراه حتى لو ضغط الزر أسفل الصفحة.",
    )
    add_para(
        doc,
        "في الخطوة الأولى (الشكل 4.3) يحدد المستخدم موقع العقار بالنقر على الخريطة أو بزر «استخدام موقعي»، ثم "
        "يدخل العنوان ونوع العقار ووصف الضرر، مع قسم اختياري لتفاصيل العقار الإضافية.",
    )
    add_figure(doc, SMOKE / "03-wizard-property.png", "4.3", "معالج البلاغ، الخطوة الأولى: موقع العقار على الخريطة ومعلوماته الأساسية", width_cm=15.5)
    add_para(
        doc,
        "في الخطوة الثانية (الشكل 4.4) يضيف الغرف والمرافق. لكل غرفة اسم ونوع وطول وعرض وارتفاع، وبطاقة "
        "مستقلة للأبواب وأخرى للنوافذ بعددها وأبعادها والجدار الذي تقع عليه. يعرض النظام فوراً المساحة "
        "والمحيط والجدران الإجمالية والصافية والحجم. وفي الخطوة الثالثة يحدد حالة كل غرفة: لم تُقيَّم، أو "
        "سليمة ظاهرياً، أو متضررة، أو غير قابلة للوصول.",
    )
    add_figure(doc, SMOKE / "04-wizard-rooms.png", "4.4", "الخطوة الثانية: أبعاد الغرفة وأبوابها ونوافذها والمساحات المحسوبة", width_cm=15.5)
    add_para(
        doc,
        "في الخطوة الرابعة (الشكل 4.5) يرفع حتى عشر صور ويطلب «تقييم الصور بالنموذج». يعيد الخادم المستوى "
        "المقترح ونسبة الثقة وملخصاً عربياً للعيوب المكتشفة، ويربط المستخدم كل صورة بغرفة وعنصر حتى تظهر "
        "اقتراحاتها عند الضرر المناسب.",
    )
    add_figure(doc, SMOKE / "05-wizard-photos-ai.png", "4.5", "الخطوة الرابعة: الصور والتحليل بالنموذج وربط كل صورة بغرفة وعنصر", width_cm=15.5)
    add_para(
        doc,
        "في الخطوة الخامسة (الشكل 4.6) يؤكد الأضرار التي اقترحها النموذج فتُملأ حقولها تلقائياً، أو يضيف "
        "ضرراً يدوياً: العنصر، ونوع الضرر من قائمة اقتراحات، والشدة، وطريقة القياس وكميته، ثم «أؤكد القياس». "
        "يعرض النظام نسبة الضرر من مساحة العنصر، ويقترح عملية الإصلاح المطابقة من الكتالوج.",
    )
    add_figure(doc, SMOKE / "06-wizard-damages.png", "4.6", "الخطوة الخامسة: تسجيل ضرر وقياسه وتأكيده", width_cm=15.5)
    add_para(
        doc,
        "في الخطوة السادسة (الشكل 4.7) يرى تقدير الكلفة: ملخص العقار والمساحات، وكلفة كل غرفة، وجدول حصر "
        "المواد والأجور ببنوده وكمياته ونسب الهدر وأسعار الوحدات، والإجمالي. إذا لم تتوفر أسعار بالعملة "
        "المختارة يختار المعالج العملة المسعّرة تلقائياً ويُعلم المستخدم بذلك. وفي الخطوة السابعة يراجع ملخص "
        "البلاغ قبل الإرسال أو الحفظ كمسودة في الحساب.",
    )
    add_figure(doc, SMOKE / "07-wizard-cost.png", "4.7", "الخطوة السادسة: تقدير كلفة الإصلاح وحصر المواد والأجور", width_cm=15.5)
    add_heading_rtl(doc, "4.2.4  صفحة الخريطة", 3)
    add_para(
        doc,
        "تعرض صفحة الخريطة (الشكل 4.8) البلاغات المسموح للدور برؤيتها على خريطة OpenStreetMap، مع مفتاح ألوان "
        "لمستويات الضرر وتجميع العلامات المتقاربة في دائرة تحمل عددها، وبنفس مرشحات قائمة البلاغات.",
    )
    add_figure(doc, SMOKE / "08-citizen-map.png", "4.8", "صفحة الخريطة مع تجميع العلامات ومفتاح مستويات الضرر", width_cm=15.5)
    add_heading_rtl(doc, "4.3  واجهات دور المشرف", 2, bookmark="bm_s4_3")
    add_heading_rtl(doc, "4.3.1  طابور المراجعة", 3)
    add_para(
        doc,
        "يتسع الشريط الجانبي للمشرف ليشمل الإحصاء والمساعدات والمواد والأسعار والمستخدمين والمنظمات. تعرض "
        "قائمة البلاغات (الشكل 4.9) بلاغات كل المستخدمين بحالاتها، ويختار المشرف منها ما هو مُرسل أو قيد "
        "المراجعة.",
    )
    add_figure(doc, SMOKE / "09-supervisor-reports.png", "4.9", "طابور مراجعة البلاغات لدى المشرف", width_cm=15.5)
    add_heading_rtl(doc, "4.3.2  شاشة المراجعة والقرار", 3)
    add_para(
        doc,
        "في قسم المراجعة (الشكل 4.10) يعدّل المشرف الوصف ومستوى الضرر ويضيف ملاحظة، ثم يتخذ أحد ثلاثة قرارات: "
        "اعتماد، أو حفظ التعديل، أو رفض مع طلب الاستكمال. يُسجَّل كل قرار في ReviewLog، وبعد الاعتماد يظهر "
        "البلاغ للمنظمات.",
    )
    add_figure(doc, SMOKE / "10-supervisor-review.png", "4.10", "شاشة المراجعة: اعتماد أو رفض أو حفظ التعديل", width_cm=15.5)
    add_heading_rtl(doc, "4.3.3  تقديرات الإصلاح والاعتماد المالي", 3)
    add_para(
        doc,
        "تعرض لوحة التقديرات (الشكل 4.11) سجل إصدارات التقدير مع اسم من أعدّه ومن اعتمده، وتفاصيل العقار، "
        "وملخص المساحات والكلفة لكل غرفة. يستطيع المشرف تعديل القياسات أو عملية الإصلاح أو التكاليف العامة مع "
        "ذكر السبب، فيُنشأ إصدار جديد، ثم يعتمد آخر إصدار مكتمل مالياً بعد اعتماد البلاغ.",
    )
    add_figure(doc, SMOKE / "11-supervisor-estimate.png", "4.11", "لوحة تقديرات الإصلاح لدى المشرف مع سجل الإصدارات وملخص الكلفة", width_cm=15.5)
    add_heading_rtl(doc, "4.3.4  كتالوج المواد والأسعار", 3)
    add_para(
        doc,
        "في صفحة «إدارة مواد البناء والأسعار» (الشكل 4.12) ثلاثة أقسام: مواد البناء، وأجور أعمال الإصلاح، "
        "وقواعد الإصلاح. لكل مادة رمز ثابت ووحدة وتصنيف وجودة وسعر وعملة ومنطقة وتاريخ سريان ومصدر للسعر. "
        "أعلى الصفحة قائمة الإحالات المفتوحة للمراجعة الهندسية. كل حفظ إصدار جديد، ويبقى سجل الإصدارات "
        "السابقة ظاهراً.",
    )
    add_figure(doc, SMOKE / "12-supervisor-catalog.png", "4.12", "إدارة مواد البناء والأسعار والأجور وقواعد الإصلاح", width_cm=15.5)
    add_heading_rtl(doc, "4.4  واجهات دور المنظمة", 2, bookmark="bm_s4_4")
    add_heading_rtl(doc, "4.4.1  تسجيل توزيع المساعدة", 3)
    add_para(
        doc,
        "تقتصر قائمة المنظمة على الخريطة والبلاغات المعتمدة والإحصاء والمساعدات. أعلى صفحة المساعدات (الشكل "
        "4.13) نموذج تسجيل توزيع: البحث برمز البلاغ، واختيار بلاغ معتمد، ونوع المساعدة، والموعد، والملاحظات. "
        "وتحته بطاقات التوزيعات مع أزرار الحالة: مخطط، قيد التنفيذ، تم التسليم، ملغى. لا تُنشأ مساعدة إلا على "
        "بلاغ معتمد.",
    )
    add_figure(doc, SMOKE / "13-org-aid.png", "4.13", "تسجيل توزيع مساعدة على بلاغ معتمد وتحديث حالته", width_cm=15.5)
    add_heading_rtl(doc, "4.4.2  لوحة الإحصاءات", 3)
    add_para(
        doc,
        "تعرض لوحة الإحصاءات (الشكل 4.14) بطاقات للبلاغات المعتمدة والمساعدات، ومنحنى نشاط آخر 30 يوماً، "
        "ومخططات دائرية حسب الحالة ومستوى الضرر، وأشرطة حسب نوع المساعدة ونوع العقار.",
    )
    add_figure(doc, SMOKE / "14-org-stats.png", "4.14", "لوحة الإحصاءات لدى منسق المنظمة", width_cm=15.5)
    add_heading_rtl(doc, "4.5  مسار الاستخدام المتكامل", 2, bookmark="bm_s4_5")
    add_para(
        doc,
        "بجمع اللقطات يتضح المسار الكامل: المواطن ينشئ البلاغ بالمعالج فيمسح الغرف ويقيس الأضرار ويرى كلفة "
        "الإصلاح (4.3 إلى 4.7) ثم يتابعه على القائمة والخريطة (4.1 و4.8)؛ والمشرف يراجع من الطابور ويقرر (4.9 "
        "و4.10)، ويعدّل التقدير ويعتمده مالياً (4.11)، ويدير الأسعار والقواعد (4.12)؛ والمنظمة تسجّل التوزيع "
        "وتتابع حالته وتقرأ الإحصاء (4.13 و4.14).",
    )
    add_heading_rtl(doc, "4.6  اختبار سيناريوهات إنشاء البلاغ", 2, bookmark="bm_s4_6")
    add_para(
        doc,
        "اختبرنا إنشاء البلاغ في المتصفح خطوة بخطوة على قاعدة بيانات محلية، ثم فتحنا كل بلاغ محفوظ وتحققنا من "
        "ظهور كل ما أُدخل. يلخص الجدول 4.2 السيناريوهات ونتائجها.",
    )
    add_table(
        doc,
        ["السيناريو", "النتيجة المتوقعة", "النتيجة"],
        [
            ["الضغط على «التالي» والنموذج فارغ", "رسالة «حدد موقع العقار»", "نجح"],
            ["موقع دون عنوان، ووصف أقصر من 10 أحرف", "رسالة واضحة لكل حالة", "أُصلح: كانت الرسالة خارج الشاشة"],
            ["«استخدام موقعي» دون صلاحية الموقع", "رسالة تطلب تحديد النقطة على الخريطة", "نجح"],
            ["غرفة 5 × 4 × 3 م بباب ونافذتين", "محيط 18 م، جدران 54 م²، صافي 48.75 م²، حجم 60 م³", "نجح؛ أُصلح ترتيب حقول الفتحات"],
            ["رفع صورتين وتقييمهما", "مستوى مقترح ونسبة ثقة وصنف العيب", "نجح"],
            ["تأكيد ضرر مكتشف آلياً", "تعبئة النوع والشدة والعنصر والصورة", "نجح"],
            ["ضرر يدوي على جدار غير الذي كُتبت له القاعدة", "مطابقة قاعدة الإصلاح", "أُصلح: كانت القاعدة مقيدة بجدار واحد"],
            ["حساب الكلفة بالعملة الافتراضية", "إجمالي محسوب", "أُصلح: اختيار العملة المسعّرة تلقائياً للمواطن والمشرف"],
            ["إرسال بلاغ كامل ثم فتحه", "ظهور كل الحقول والغرف والأضرار والصور والحصر", "نجح؛ أُصلح عرض المُعدّ كمعرّف"],
            ["الإرسال دون صور", "منع الإرسال برسالة واضحة", "نجح"],
            ["مسودة في الحساب ثم إضافة صورة وإرسالها من صفحة البلاغ", "حالة «مُرسل»", "نجح"],
            ["حفظ على الجهاز ثم إعادة التحميل", "استعادة البيانات والصور", "نجح؛ أُصلح ظهور شريط المسودة أثناء التعبئة"],
        ],
        "سيناريوهات اختبار إنشاء البلاغ ونتائجها",
        "4.2",
    )
    add_para(
        doc,
        "اكتشف الاختبار عشر مشكلات وأصلحناها جميعاً ثم أعدنا اختبارها. أهمها أن الكلفة لم تكن تُحسب أبداً "
        "بالإعدادات الافتراضية لأن البلاغ يبدأ بالليرة السورية والأسعار التجريبية بالدولار، وأن هذه المشكلة "
        "بقيت لحساب المواطن تحديداً لأنه لا يرى قائمة الأسعار؛ فأضفنا نقطة نهاية تعيد العملات المسعّرة فقط. "
        "ومنها أن قواعد الإصلاح كانت مربوطة بجدار واحد، فأصبحت تنطبق على كل الجدران مع اختبارين آليين جديدين، "
        "وأن رسائل الخطأ كانت تظهر خارج مجال الرؤية.",
    )
    add_para(
        doc,
        "خلاصة الفصل: وثّقنا الواجهات الفعلية بأربع عشرة لقطة مرقّمة تغطي الأدوار الثلاثة ومعالج البلاغ "
        "بخطواته، وشرحنا وظيفة كل صفحة وموقعها في المسار، ثم عرضنا اختبار السيناريوهات والمشكلات التي كشفها "
        "وكيف عالجناها.",
        bold=True,
    )

    # ===================== CHAPTER 5 =====================
    chapter_title(doc, "الفصل الخامس   —   الآفاق المستقبلية والصعوبات", bookmark="bm_ch5")

    add_heading_rtl(doc, "5.1  الآفاق المستقبلية", 2, bookmark="bm_s5_1")
    add_heading_rtl(doc, "5.1.1  التوسعات التقنية", 3)
    add_list(
        doc,
        [
            "طابور استدلال للرؤية عند ارتفاع الحمل.",
            "تخزين سحابي للصور بدل المحلي.",
            "تطبيق جوال أو PWA للإبلاغ الميداني.",
            "مضلعات أحياء واستعلامات مكانية أغنى.",
            "إشعارات فورية عند تغيّر حالة البلاغ.",
            "ربط الكتالوج بنشرات أسعار مواد دورية بدل الإدخال اليدوي، مع تحويل عملات موثّق المصدر.",
            "قياس الأبعاد من الصور بمرجع معروف الطول لتسريع مسح الغرف.",
        ],
    )
    add_heading_rtl(doc, "5.1.2  التحسينات الوظيفية", 3)
    add_list(
        doc,
        [
            "جدول دقة النموذج لكل صنف على مجموعة اختبار ثابتة.",
            "مراجعة جدول الشدة مع مهندس إنشائي قبل نشر ميداني واسع.",
            "تحليلات زمنية وجغرافية أغنى.",
            "تصدير PDF للبلاغ المعتمد وحصر الكميات وسجل المراجعة.",
            "دور مهندس إنشائي يغلق الإحالات الهندسية باعتماد موقّع.",
            "قوالب غرف جاهزة (شقة نموذجية، بيت عربي) لتسريع الإدخال.",
        ],
    )

    add_heading_rtl(doc, "5.2  الصعوبات التي واجهناها", 2, bookmark="bm_s5_2")
    add_heading_rtl(doc, "5.2.1  تحديات تقنية", 3)
    add_list(
        doc,
        [
            "ضبط RBAC على الخادم لا على إخفاء الأزرار فقط.",
            "تشغيل YOLOv8 داخل Node عبر ONNX مع letterbox وفك المخرجات.",
            "تجميع كشف متعدد الصور دون تضخيم الشدة بكشوف ضعيفة.",
            "ضبط CORS بين Vite وNestJS.",
            "توحيد العقود عبر packages/shared.",
            "دقة الحساب المالي: تجنّب أخطاء الفاصلة العائمة وتقريب كل بند قبل الجمع ليطابق الإجمالي ما يراه المستخدم.",
            "تصميم كتالوج بإصدارات لا تُعدَّل يبقى معه كل تقدير قديم قابلاً للتفسير بأسعاره.",
            "اكتشاف أخطاء لا تظهر إلا بحساب دور معيّن، كاختيار العملة الذي نجح للمشرف وفشل للمواطن.",
        ],
    )
    add_heading_rtl(doc, "5.2.2  تحديات منهجية", 3)
    add_list(
        doc,
        [
            "تحديد النطاق: فرز وتوثيق لا تقرير إنشائي موقّع.",
            "التوازن بين الدراسة والعمل المشترك.",
            "مقاومة توسّع النطاق حول مسار بلاغ → مراجعة → مساعدة.",
            "مزامنة توثيق الأطروحة واللقطات مع تطوّر الواجهة؛ لذلك أتمتنا التقاط اللقطات ورسم المخططات.",
            "رسم حدود واضحة لما يسعّره النظام وما يحيله لمهندس، حتى لا يُفهم التقدير على أنه تقرير إنشائي.",
        ],
    )

    add_para(
        doc,
        "خلاصة الفصل: عرضنا مسارات تطوير لاحقة، واستعرضنا بشفافية التحديات التي واجهناها كفريق ثنائي وكيف صقلت تجربتنا.",
        bold=True,
    )

    # ===================== REFERENCES =====================
    chapter_title(doc, "المراجع والمصادر", bookmark="bm_refs")
    refs = [
        "1. NestJS Official Documentation — https://docs.nestjs.com",
        "2. React Documentation — https://react.dev",
        "3. Prisma ORM Documentation — https://www.prisma.io/docs",
        "4. PostgreSQL Official Documentation — https://www.postgresql.org/docs",
        "5. Vite Documentation — https://vitejs.dev",
        "6. Tailwind CSS Documentation — https://tailwindcss.com/docs",
        "7. JWT Introduction — https://jwt.io/introduction",
        "8. TanStack React Query — https://tanstack.com/query",
        "9. Leaflet Documentation — https://leafletjs.com",
        "10. Ultralytics YOLOv8 — https://docs.ultralytics.com",
        "11. ONNX Runtime — https://onnxruntime.ai",
        "12. Mayya et al., PECCD dataset — Mendeley Data, 2025",
        "13. Zod Documentation — https://zod.dev",
        "14. Docker Documentation — https://docs.docker.com",
        "15. React Router Documentation — https://reactrouter.com",
        "16. Jest Documentation — https://jestjs.io",
        "17. DamSegment dataset — Mendeley Data — https://data.mendeley.com/datasets/z5z6gtt5t4/1",
        "18. Honeycomb defect detection — Roboflow Universe — https://universe.roboflow.com/constructiondataset-fbeis/honeycomb_defect_detection-krm6t",
        "19. Prova concrete defects — Roboflow Universe — https://universe.roboflow.com/farhanjhv-chv4t/prova-ewxck-dztea",
        "20. Lexo Concrete defect detection — Roboflow Universe — https://universe.roboflow.com/lexo-qpwz7/concrete-defect-detection-zuym8-u3uvi",
        "21. Structural Defects — Roboflow Universe — https://universe.roboflow.com/project-ida/structural-defects-cmies",
        "22. Cracks In Concrete Structures (CICS) dataset",
        "23. Building Surface Defect Detection dataset (local Building Surface / Hugging Face lineage)",
        "24. Mayya et al., PECCD — https://doi.org/10.17632/w7549ryvx2.1",
        "25. OMG Unified Modeling Language (UML) 2.5.1 Specification — https://www.omg.org/spec/UML",
        "26. PostGIS Documentation — https://postgis.net/documentation",
        "27. Playwright Documentation — https://playwright.dev",
        "28. Decimal.js (arbitrary-precision decimal type used by Prisma) — https://mikemcl.github.io/decimal.js",
        "29. MDN Web Docs: IndexedDB API — https://developer.mozilla.org/docs/Web/API/IndexedDB_API",
        "30. Mermaid Entity Relationship Diagrams — https://mermaid.js.org/syntax/entityRelationshipDiagram.html",
    ]
    for r in refs:
        add_para(doc, r, size=12, space_after=6, justify=False, english=True)

    # ===================== ENGLISH ABSTRACT (LAST PAGE) =====================
    page_break(doc)
    p = doc.add_paragraph()
    set_ltr_para(p)
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = p.add_run("Abstract")
    style_run(run, size=18, bold=True, english=True)
    add_bookmark(p, "bm_abstract_en")

    add_para(
        doc,
        "This graduation project presents an integrated web platform for documenting property damage after disasters "
        "or localized incidents. We designed a single channel that connects citizens and residents with a supervisor "
        "and aid organizations. A report carries a geographic location, a description, and photographs. A YOLOv8 object "
        "detector, exported to ONNX and executed inside the NestJS API, proposes an initial damage level. A human "
        "supervisor still approves, rejects, or edits the report. Organizations then attach planned, in-progress, or "
        "delivered aid only to approved reports.",
        size=13,
        english=True,
    )
    add_para(
        doc,
        "We then extended the report from a damage level to an actionable repair estimate. The reporter surveys "
        "each room with its dimensions, doors and windows, then measures and confirms every damage. The server "
        "matches each damage to a versioned repair rule from a catalog of materials and labor rates and prices a "
        "bill of quantities with exact decimal arithmetic, rounding every line half-up to two places. Anything "
        "that may affect structural safety is referred for engineering review instead of being priced. A "
        "supervisor approves the estimate financially, and the platform measures how much of the approved cost "
        "the delivered aid covers.",
        size=13,
        english=True,
    )
    add_para(
        doc,
        "We built the system as a monorepo: a React client with Vite, Tailwind CSS, and Leaflet; a NestJS API; a shared "
        "package for contracts and detection aggregation; and PostgreSQL accessed through Prisma. Six fixed PECCD defect "
        "classes drive the vision pipeline. We improved the detector in stages: a PECCD-only YOLOv8n baseline "
        "(mAP@0.5 ≈ 61.8%), dataset enrichment from multiple public sources via class remapping without changing "
        "platform damage levels (expanded to 16,161 images; YOLOv8n mAP@0.5 ≈ 67.3%), and a final YOLOv8s model "
        "(mAP@0.5 ≈ 77.4%, Precision ≈ 77.4%, Recall ≈ 72.0%). Chapter 3 documents the training stages, datasets, "
        "metrics, and result figures, together with the use case diagram, the entity relationship diagram and the "
        "estimation model; Chapter 4 documents the redesigned UI with fourteen screenshots and the end-to-end test "
        "scenarios of report creation.",
        size=13,
        english=True,
    )
    add_para(
        doc,
        "Keywords: damage documentation, YOLOv8, ONNX Runtime, PECCD, dataset enrichment, GIS, aid distribution, "
        "repair cost estimation, bill of quantities, "
        "role-based access control, React, NestJS.",
        size=13,
        bold=True,
        english=True,
    )

    return doc


def main():
    build()  # first pass collects headings, figures and tables
    PREV.update(headings=list(HEADINGS), figures=list(FIGURES), tables=list(TABLES))
    doc = build()
    doc.save(OUT)
    print("saved", OUT)
    print("figures registered", len(FIGURES), "tables registered", len(TABLES))
    update_fields_in_word(OUT)


if __name__ == "__main__":
    main()
