import os
import re
from pathlib import Path
from typing import Optional

import pandas as pd
from dotenv import load_dotenv
from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel

from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_classic.prompts import PromptTemplate
from langchain_classic.chains import LLMChain

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

# Load Dataset (products.csv is never modified)
df = pd.read_csv(BASE_DIR / "products.csv")


def _extract_images(raw: object) -> tuple[str, list[str]]:
    """Extract primary image URL and up to 6 unique real image URLs from CSV images column."""
    s = "" if pd.isna(raw) else str(raw)
    urls: list[str] = []

    for key in ("hi_res", "large"):
        match = re.search(rf"'{key}':\s*array\(\[(.*?)\]", s, re.S)
        if match:
            found = re.findall(r"https://[^\s'\",]+", match.group(1))
            for url in found:
                if url not in urls:
                    urls.append(url)
            if urls:
                break

    if not urls:
        for url in re.findall(r"https://[^\s'\",]+", s):
            if url not in urls:
                urls.append(url)

    primary = urls[0] if urls else ""
    return primary, urls[:6]


def _parse_array_strings(raw: object) -> list[str]:
    """Parse numpy-style string arrays stored in products.csv."""
    if pd.isna(raw):
        return []
    s = str(raw).strip()
    if not s or s == "[]":
        return []

    matches = re.findall(r"'((?:[^'\\]|\\.)*)'|\"((?:[^\"\\]|\\.)*)\"", s)
    items: list[str] = []
    for single_quoted, double_quoted in matches:
        text = single_quoted if single_quoted else double_quoted
        text = text.replace("\\n", " ").replace("\\r", " ").replace('""', '"')
        text = re.sub(r"\s+", " ", text).strip()
        if text:
            items.append(text)
    return items


def _build_catalog(dataframe: pd.DataFrame) -> list[dict]:
    """Convert products.csv rows into clean JSON-serializable product records."""
    records: list[dict] = []

    for _, row in dataframe.iterrows():
        primary_img, gallery = _extract_images(row.get("images"))
        categories = _parse_array_strings(row.get("categories"))
        features = _parse_array_strings(row.get("features"))[:6]
        desc_parts = _parse_array_strings(row.get("description"))
        description = " ".join(desc_parts)
        if len(description) > 650:
            description = description[:647].rsplit(" ", 1)[0] + "..."

        raw_price = row.get("price_numeric", row.get("price"))
        try:
            price_num = round(float(raw_price), 2)
        except (TypeError, ValueError):
            price_num = 0.0

        raw_rating = row.get("average_rating")
        try:
            rating = round(float(raw_rating), 1)
        except (TypeError, ValueError):
            rating = 0.0

        raw_rating_count = row.get("rating_number")
        try:
            rating_count = int(float(raw_rating_count))
        except (TypeError, ValueError):
            rating_count = 0

        main_cat = row.get("main_category")
        if pd.isna(main_cat) or not str(main_cat).strip():
            main_cat = categories[0] if categories else "Electronics"
        else:
            main_cat = str(main_cat).strip()

        store = row.get("store")
        store_str = "" if pd.isna(store) else str(store).strip()

        asin = row.get("parent_asin")
        asin_str = "" if pd.isna(asin) else str(asin).strip()

        title = row.get("title")
        title_str = "" if pd.isna(title) else str(title).strip()

        records.append({
            "parent_asin": asin_str,
            "title": title_str,
            "price": price_num,
            "price_numeric": price_num,
            "average_rating": rating,
            "rating_number": rating_count,
            "store": store_str,
            "main_category": main_cat,
            "categories": categories,
            "image": primary_img,
            "gallery": gallery,
            "description": description,
            "features": features,
        })

    return records


CATALOG = _build_catalog(df)

default_products_data = df[
    ["title", "price", "average_rating"]
].head(50).to_string(index=False)


def _select_products_for_question(question: str, max_items: int = 50) -> str:
    """Select the most relevant real rows from products.csv for the user's question."""
    q = question.lower().strip()
    stop_words = {
        "show", "me", "the", "best", "good", "find", "need", "want", "looking",
        "for", "with", "under", "below", "over", "above", "between", "and", "or",
        "are", "you", "have", "any", "top", "rated", "cheap", "budget", "price",
        "product", "products", "electronics", "recommend", "suggest", "compare",
        "can", "what", "which", "please", "give", "list", "about", "that", "this",
    }
    tokens = [t for t in re.findall(r"[a-z0-9]+", q) if len(t) > 1 and t not in stop_words]

    # Parse optional price ceiling like "under $50" / "below 100"
    max_price = None
    m_under = re.search(r"(?:under|below|less than|max|budget)\s*\$?\s*(\d+(?:\.\d+)?)", q)
    if m_under:
        max_price = float(m_under.group(1))

    min_price = None
    m_over = re.search(r"(?:over|above|more than|min)\s*\$?\s*(\d+(?:\.\d+)?)", q)
    if m_over:
        min_price = float(m_over.group(1))

    if not tokens and max_price is None and min_price is None:
        return default_products_data

    scored = []
    for item in CATALOG:
        price = item["price_numeric"]
        if max_price is not None and price > max_price:
            continue
        if min_price is not None and price < min_price:
            continue

        haystack = " ".join([
            item["title"],
            item["store"],
            item["main_category"],
            " ".join(item["categories"]),
        ]).lower()

        score = sum(3 if tok in item["title"].lower() else 1 for tok in tokens if tok in haystack)
        if score > 0 or not tokens:
            scored.append((score, item["average_rating"], item["rating_number"], item))

    if not scored:
        return default_products_data

    scored.sort(key=lambda x: (x[0], x[1], x[2]), reverse=True)
    selected = [x[3] for x in scored[:max_items]]
    subset = pd.DataFrame([
        {
            "title": p["title"],
            "price": p["price"],
            "average_rating": p["average_rating"],
        }
        for p in selected
    ])
    return subset.to_string(index=False)


# Gemini Model
llm = ChatGoogleGenerativeAI(
    model="gemini-3.5-flash",
    google_api_key=os.getenv("GEMINI_API_KEY"),
    temperature=0,
    max_retries=1,
    timeout=20,
)

# Prompt
prompt = PromptTemplate(
    input_variables=["question", "products"],
    template="""
You are an electronics shopping assistant.

Products:
{products}

Customer Question:
{question}

Rules:
1. Show maximum 5 products.
2. Never write a paragraph.
3. Use only the given product data.
4. Do not invent information.

Format your answer exactly like this:

Here are your matching products:

1. Product Name: 
   Price:
   Rating:

2. Product Name:
   Price:
   Rating:

Keep the answer short and clear.
"""
)

# LangChain
chain = LLMChain(llm=llm, prompt=prompt)


def ask_question(question: str) -> str:
    relevant_products = _select_products_for_question(question)
    response = chain.invoke({
        "question": question,
        "products": relevant_products
    })
    return response["text"]


# FastAPI
app = FastAPI(title="NovaTech Store API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"]
)


class ChatRequest(BaseModel):
    question: str


@app.get("/")
def home():
    return FileResponse(BASE_DIR / "index.html")


@app.get("/style.css")
def serve_css():
    return FileResponse(BASE_DIR / "style.css", media_type="text/css")


@app.get("/script.js")
def serve_js():
    return FileResponse(BASE_DIR / "script.js", media_type="application/javascript")


@app.get("/favicon.ico")
def serve_favicon():
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">'
        '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
        '<stop offset="0" stop-color="#0071e3"/>'
        '<stop offset="1" stop-color="#06b6d4"/>'
        '</linearGradient></defs>'
        '<rect width="32" height="32" rx="9" fill="url(#g)"/>'
        '<rect x="9" y="9" width="14" height="14" rx="3.5" fill="none" stroke="#fff" stroke-width="2"/>'
        '<circle cx="16" cy="16" r="2.5" fill="#fff"/>'
        '<path d="M13 6v3M19 6v3M13 23v3M19 23v3M6 13h3M6 19h3M23 13h3M23 19h3" '
        'stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>'
        '</svg>'
    )
    return Response(content=svg, media_type="image/svg+xml")


@app.get("/health")
def health():
    return {
        "status": "ok",
        "message": "NovaTech Store is running!",
        "products_count": len(CATALOG),
    }


@app.post("/chat")
def chat(request: ChatRequest):
    question = request.question.strip()
    if not question:
        return {"error": "Please enter a valid question."}
    try:
        answer = ask_question(question)
        return {"answer": answer}
    except Exception as e:
        print("ERROR DETAILS:", repr(e))
        err_text = str(e)
        if "429" in err_text or "RESOURCE_EXHAUSTED" in err_text or "quota" in err_text.lower():
            return {
                "error": (
                    "Gemini API quota limit reached (429 RESOURCE_EXHAUSTED). "
                    "Please wait for your free-tier daily quota to reset or check your API billing plan in Google AI Studio."
                )
            }
        return {"error": f"AI service error: {err_text}"}


@app.get("/products")
def get_products(
    q: Optional[str] = Query(default=None, description="Search products by title, brand, or category"),
    category: Optional[str] = Query(default=None, description="Filter by main_category"),
    sort: Optional[str] = Query(default=None, description="Sort: price_asc, price_desc, rating_desc, reviews_desc"),
    min_price: Optional[float] = Query(default=None, ge=0),
    max_price: Optional[float] = Query(default=None, ge=0),
    limit: Optional[int] = Query(default=None, ge=1, le=500),
):
    results = CATALOG

    if q and q.strip():
        needle = q.strip().lower()
        results = [
            p for p in results
            if needle in p["title"].lower()
            or needle in p["store"].lower()
            or needle in p["main_category"].lower()
            or any(needle in c.lower() for c in p["categories"])
        ]

    if category and category.strip() and category.strip().lower() != "all":
        cat_lower = category.strip().lower()
        results = [p for p in results if p["main_category"].lower() == cat_lower]

    if min_price is not None:
        results = [p for p in results if p["price_numeric"] >= min_price]

    if max_price is not None:
        results = [p for p in results if p["price_numeric"] <= max_price]

    if sort == "price_asc":
        results = sorted(results, key=lambda p: p["price_numeric"])
    elif sort == "price_desc":
        results = sorted(results, key=lambda p: p["price_numeric"], reverse=True)
    elif sort == "rating_desc":
        results = sorted(results, key=lambda p: (p["average_rating"], p["rating_number"]), reverse=True)
    elif sort == "reviews_desc":
        results = sorted(results, key=lambda p: (p["rating_number"], p["average_rating"]), reverse=True)

    if limit is not None:
        results = results[:limit]

    return results
