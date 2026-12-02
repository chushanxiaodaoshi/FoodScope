"""Shared statistics for historical review rows and source restaurant snapshots."""
from collections import Counter, defaultdict
from math import log1p
from statistics import correlation, mean, quantiles


def restaurant_rows(reviews):
    groups = defaultdict(list)
    for review in reviews:
        if review.get("business_id"):
            groups[review["business_id"]].append(review)
    restaurants = []
    for business_id, group in groups.items():
        snapshots = {(row.get("business_stars"), row.get("review_count")) for row in group}
        rating, count = next(iter(snapshots)) if len(snapshots) == 1 else (None, None)
        first = group[0]
        restaurants.append(dict(business_id=business_id, name=first["restaurant"],
                                city=first["city"], cuisine=first["cuisine"],
                                business_stars=rating, review_count=count,
                                sample_count=len(group)))
    return restaurants


def rating_statistics(values):
    if not values:
        return None
    q1, median, q3 = quantiles(values * 2 if len(values) == 1 else values,
                               n=4, method="inclusive")
    iqr = q3 - q1
    inside = [value for value in values if q1 - 1.5 * iqr <= value <= q3 + 1.5 * iqr]
    lower, upper = min(inside), max(inside)
    return dict(mean=mean(values), q1=q1, median=median, q3=q3, iqr=iqr,
                lower=lower, upper=upper,
                outliers=[value for value in values if value < lower or value > upper])


def summarize(reviews):
    restaurants = restaurant_rows(reviews)
    scores = [row["rating"] for row in reviews]
    counts = Counter(scores)
    months = defaultdict(list)
    for row in reviews:
        months[row["date"][:7]].append(row["rating"])
    pairs = [(row["review_count"], row["business_stars"]) for row in restaurants
             if row["review_count"] is not None and row["business_stars"] is not None]
    x, y = zip(*pairs) if pairs else ([], [])
    return dict(review_count=len(scores), restaurant_count=len(restaurants),
                city_count=len({(row["city"], row.get("state")) for row in reviews}),
                rating_statistics=rating_statistics(scores),
                score_distribution={star: counts[star] for star in range(1, 6)},
                high_rating_share=sum(value >= 4 for value in scores) / len(scores) if scores else None,
                months=[dict(month=month, count=len(values), mean=mean(values))
                        for month, values in sorted(months.items())],
                pearson=correlation(x, y) if len(set(x)) > 1 and len(set(y)) > 1 else None,
                correlation_sample=len(pairs))


def search_restaurants(reviews, minimum_rating=0, limit=5):
    candidates = [row for row in restaurant_rows(reviews)
                  if row["business_stars"] is not None and row["business_stars"] >= minimum_rating
                  and row["review_count"] is not None]
    maximum = max((row["review_count"] for row in candidates), default=0)
    for row in candidates:
        popularity = log1p(row["review_count"]) / log1p(maximum) if maximum else 0
        row["score"] = .75 * (row["business_stars"] - 1) / 4 + .25 * popularity
    return sorted(candidates, key=lambda row: (-row["score"], row["business_id"]))[:limit]

def exploration_data(reviews):
    """Prepare per-cuisine box plots and Gaussian KDE, plus store snapshots."""
    from math import exp
    from statistics import stdev

    groups = defaultdict(list)
    for review in reviews:
        groups[review["cuisine"]].append(review["rating"])
    distributions = []
    for name, values in sorted(groups.items(), key=lambda item: (-len(item[1]), item[0])):
        density = []
        if len(values) >= 10 and len(set(values)) > 1:
            bandwidth = 1.06 * stdev(values) * len(values) ** (-0.2)
            counts = Counter(values)
            scores = [1 + index / 10 for index in range(41)]
            weights = [sum(count * exp(-0.5 * ((score-value)/bandwidth)**2)
                           for value, count in counts.items()) for score in scores]
            peak = max(weights)
            density = [[score, weight/peak] for score, weight in zip(scores, weights)]
        distributions.append(dict(name=name, n=len(values), stats=rating_statistics(values),
                                  density=density))
    points = [row for row in restaurant_rows(reviews)
              if row["business_stars"] is not None and row["review_count"] is not None]
    return dict(distributions=distributions, points=points)

def analysis_plan(question):
    """Route supported questions to a named, read-only statistics tool."""
    routes = (
        ("get_correlation", ("相关", "散点")),
        ("get_outliers", ("异常", "离群")),
        ("get_rating_statistics", ("稳定", "箱线", "小提琴", "中位数")),
        ("get_score_distribution", ("星级分布", "五星占比")),
        ("get_review_trends", ("趋势", "变好", "下降", "最近")),
        ("get_city_cuisine_matrix", ("热力图", "城市分布")),
        ("get_cuisine_ranking", ("菜系", "口碑", "比较")),
    )
    return next((name for name, terms in routes if any(term in question for term in terms)), None)


def run_analysis_tool(name, reviews, question):
    """Return structured results with a chart drawn only from the result."""
    stats = summarize(reviews)
    if name == "get_correlation":
        return dict(chart="scatter", **{k:stats[k] for k in ("pearson", "correlation_sample")},
                    points=exploration_data(reviews)["points"])
    if name in ("get_outliers", "get_rating_statistics"):
        groups = exploration_data(reviews)["distributions"][:8]
        return dict(chart="violin" if "小提琴" in question else "box", distributions=groups)
    if name == "get_score_distribution":
        return dict(chart="histogram", values=stats["score_distribution"])
    if name == "get_review_trends":
        return dict(chart="line", months=stats["months"][-24:])
    groups = defaultdict(list)
    for row in reviews:
        key = (row["city"], row["cuisine"]) if name == "get_city_cuisine_matrix" else (row["cuisine"],)
        groups[key].append(row["rating"])
    keys = sorted(groups, key=lambda key: (-mean(groups[key]), -len(groups[key]), key))
    if name == "get_city_cuisine_matrix":
        cities = {key for key,count in Counter(row["city"] for row in reviews).most_common(8)}
        cuisines = {key for key,count in Counter(row["cuisine"] for row in reviews).most_common(8)}
        return dict(chart="heatmap", values=[dict(city=k[0],name=k[1],count=len(groups[k]),mean=mean(groups[k]))
                                            for k in keys if k[0] in cities and k[1] in cuisines])
    mentioned = [key for key in keys if key[0] in question]
    if len(mentioned) >= 2:
        keys = mentioned
    return dict(chart="ranking", values=[dict(name=k[0], count=len(groups[k]),mean=mean(groups[k])) for k in keys[:8]])
