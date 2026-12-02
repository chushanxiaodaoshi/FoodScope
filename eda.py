"""Generate the paper's EDA tables from the same static US sample as the app."""
from collections import defaultdict
from pathlib import Path

from analysis_tools import summarize
from server import read_data


def report():
    data = read_data()
    reviews = data["reviews"]
    stats = summarize(reviews)
    if data["meta"]["mode"] != "real" or not reviews:
        raise SystemExit("先导入 Yelp 数据，再生成 EDA。")
    overall = stats["rating_statistics"]["mean"]
    lines = [
        "# FoodScope 美国餐饮样本 EDA",
        "",
        f"来源为 {data['meta']['source']}。有效评论日期为 {reviews[0]['date']} 至 {reviews[-1]['date']}。",
        f"共有 {len(reviews):,} 条评论、{stats['restaurant_count']:,} 个餐厅代理标识和 {stats['city_count']} 个城市与州组合。",
        f"评论均分 {overall:.4f}，4–5 星占 {stats['high_rating_share']:.2%}。",
        f"按单条评论星级计算的中位数为 {stats['rating_statistics']['median']:.1f}，IQR 为 {stats['rating_statistics']['iqr']:.1f}。",
        f"历史商家评分与商家总评论数的 Pearson r 为 {stats['pearson']:.4f}，有效餐厅 n = {stats['correlation_sample']:,}。",
        "",
        "餐厅代理标识按规范化后的名称、城市和州生成。同城同名分店可能合并。商家总评论数是历史快照。",
        "抽样评论数量用于描述数据覆盖。月度均分按当月每条评论等权计算。",
        "",
        "## 星级频数",
        "",
        "| 星级 | 评论数 | 占比 |",
        "|---|---:|---:|",
    ]
    for star, count in stats["score_distribution"].items():
        lines.append(f"| {star} | {count:,} | {count/len(reviews):.2%} |")

    for title, dimensions in (("城市", ("city", "state")), ("菜系", ("cuisine",))):
        groups = defaultdict(list)
        for review in reviews:
            groups[tuple(review[key] for key in dimensions)].append(review)
        lines.extend(["", f"## {title}分组", "", f"| {title} | 样本餐厅数 | 样本评论数 | 评论均分 | 相对整体 |",
                      "|---|---:|---:|---:|---:|"])
        for key, rows in sorted(groups.items(), key=lambda item: (-len(item[1]), item[0])):
            stores = len({row["business_id"] for row in rows if row.get("business_id")})
            mean = sum(row["rating"] for row in rows) / len(rows)
            lines.append(f"| {' / '.join(key)} | {stores:,} | {len(rows):,} | {mean:.2f} | {mean-overall:+.2f} |")

    lines.extend(["", "## 月度序列", "", "| 月份 | 评论数 | 均分 |", "|---|---:|---:|"])
    for month in stats["months"]:
        lines.append(f"| {month['month']} | {month['count']:,} | {month['mean']:.3f} |")
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    output = Path(__file__).with_name("EDA.md")
    output.write_text(report(), encoding="utf-8")
    print(output)

