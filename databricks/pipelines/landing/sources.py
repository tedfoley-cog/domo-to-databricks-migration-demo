"""Bronze landing for the Meridian dealer mart.

Locally this reads the CSV extracts in domo_export/data. On Databricks the same bronze tables are produced by
Lakeflow Connect (Salesforce, Google Ads, Meta Ads, GA4), Auto Loader (DMS S3 feed, dealer master sheet export)
and a one-time extract of the Domo-only webform. Columns are renamed to the source-native names those connectors
emit, so the Domo display names ("Dealer Code", "Cost Micros", ...) do not leak into the lakehouse.
"""
from pyspark import pipelines as dp
from pyspark.sql import SparkSession

spark = SparkSession.active()
LANDING = spark.conf.get("meridian.landing_dir", "domo_export/data")

SOURCES = {
    "bronze_sfdc_lead": ("sfdc_lead.csv", [
        ("Id", "Id", "string"), ("CreatedDate", "CreatedDate", "timestamp"), ("LastModifiedDate", "LastModifiedDate", "timestamp"),
        ("Dealer_Code__c", "Dealer_Code__c", "string"), ("LeadSource", "LeadSource", "string"), ("Lead_Type__c", "Lead_Type__c", "string"),
        ("Vehicle_Model__c", "Vehicle_Model__c", "string"), ("Status", "Status", "string"), ("Is_Test__c", "Is_Test__c", "boolean"),
        ("Duplicate_Flag__c", "Duplicate_Flag__c", "boolean"), ("Email_Hash__c", "Email_Hash__c", "string"), ("Trade_In__c", "Trade_In__c", "boolean")]),
    "bronze_dms_vehicle_sales": ("dms_vehicle_sales.csv", [
        ("Deal Number", "deal_number", "string"), ("Dealer Code", "dealer_code", "string"), ("Sale Date", "sale_date", "date"),
        ("VIN", "vin", "string"), ("New/Used", "new_used", "string"), ("Model", "model", "string"),
        ("Customer Email Hash", "customer_email_hash", "string"), ("Front Gross", "front_gross", "double"),
        ("Back Gross", "back_gross", "double"), ("Deal Status", "deal_status", "string")]),
    "bronze_ga4_dealer_sessions": ("ga4_sessions.csv", [
        ("date", "date", "date"), ("dealerCode", "custom_event_dealer_code", "string"),
        ("sessionDefaultChannelGroup", "session_default_channel_group", "string"), ("sessions", "sessions", "bigint"),
        ("engagedSessions", "engaged_sessions", "bigint"), ("keyEvents", "key_events", "bigint"), ("screenPageViews", "screen_page_views", "bigint")]),
    "bronze_google_ads_campaign_stats": ("google_ads.csv", [
        ("Date", "segments_date", "date"), ("Customer ID", "customer_id", "string"), ("Campaign ID", "campaign_id", "string"),
        ("Campaign Name", "campaign_name", "string"), ("Cost Micros", "metrics_cost_micros", "bigint"),
        ("Impressions", "metrics_impressions", "bigint"), ("Clicks", "metrics_clicks", "bigint"), ("Conversions", "metrics_conversions", "double")]),
    "bronze_meta_ads_insights": ("meta_ads.csv", [
        ("Date Start", "date_start", "date"), ("Account ID", "account_id", "string"), ("Campaign Name", "campaign_name", "string"),
        ("Spend", "spend", "double"), ("Impressions", "impressions", "bigint"), ("Link Clicks", "inline_link_clicks", "bigint"),
        ("Leads", "leads", "bigint")]),
    "bronze_dealer_master": ("dealer_master.csv", [
        ("Dealer Code", "dealer_code", "string"), ("Dealer Name", "dealer_name", "string"), ("Region", "region", "string"),
        ("Zone", "zone", "string"), ("State", "state", "string"), ("City", "city", "string"), ("Program Tier", "program_tier", "string"),
        ("Enrolled Date", "enrolled_date", "date"), ("Monthly Media Budget", "monthly_media_budget", "double"), ("Active", "active", "string")]),
    "bronze_coop_adjustments": ("coop_adjustments.csv", [
        ("Dealer Code", "dealer_code", "string"), ("Month", "month", "string"), ("Adjustment Amount", "adjustment_amount", "double"),
        ("Reason", "reason", "string"), ("Entered By", "entered_by", "string"), ("Entered At", "entered_at", "timestamp")]),
}


def _reader(file_name, columns):
    schema = ", ".join(f"`{src}` {typ}" for src, _, typ in columns)
    df = (spark.read.option("header", True).option("timestampFormat", "yyyy-MM-dd'T'HH:mm:ss")
          .option("ignoreLeadingWhiteSpace", False).option("ignoreTrailingWhiteSpace", False)
          .schema(schema).csv(f"{LANDING}/{file_name}"))
    for src, dst, _ in columns:
        if src != dst:
            df = df.withColumnRenamed(src, dst)
    return df


def _register(name, file_name, columns):
    @dp.materialized_view(name=name, comment=f"Bronze landing of {file_name}")
    def _table():
        return _reader(file_name, columns)


for _name, (_file, _cols) in SOURCES.items():
    _register(_name, _file, _cols)
