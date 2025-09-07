sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/m/MessageToast",
    "sap/m/MessageBox",
    "sap/m/Text",
    "sap/m/Column",
    "sap/m/ObjectNumber",
], function (Controller, JSONModel, Filter, FilterOperator, MessageToast, MessageBox, Text, Column, ObjectNumber) {
    "use strict";

    return Controller.extend("com.pricecompare.pricecomparision.controller.CompareRFQ", {
        CONFIG: {
            COUNTDOWN_INTERVAL: 1000 // 1 second
        },

        onInit: function () {
            this.oRouter = this.getOwnerComponent().getRouter();
            this.oRouter.getRoute("RouteCompareRFQ").attachPatternMatched(this._onRouteMatched, this);

            // Initialize models
            this._initializeModels();
        },

        _initializeModels: function () {
            this._setModel("oHeaderModel", { results: [] });
            this._setModel("oItemsModel", { results: [] });
            this._setModel("oChartModel", { chartData: [], supplierDetails: [] });
            this._setModel("oCountdownModel", { days: "--", hours: "--", mins: "--", secs: "--" });
            this._setModel("oProcessFlowModel", {}); // Model for process flow
            this._setModel("oTableDataModel", { quotations: [], materials: [] });
        },

        /* === DATA LOADING === */
        _loadData: async function (rfqNum) {
            const oHeaderModel = this.getView().getModel("oHeaderModel");
            const oItemsModel = this.getView().getModel("oItemsModel");

            let aFilters = [
                new Filter("RfqNumber", FilterOperator.EQ, rfqNum),
            ];

            await Promise.all([
                this._loadEntity("/RFQHeaders", aFilters, "oHeaderModel"),
                this._loadEntity("/RFQItems", aFilters, "oItemsModel"),
            ]);

            // Load chart data separately to transform it
            await this._loadChartData(aFilters);

            const oHeaderData = oHeaderModel.getProperty("/results")[0];
            const oItemsData = oItemsModel.getProperty("/results");

            if (oHeaderData) {
                this._startCountdown(oHeaderData.EventEndDate);
                this._setupProcessFlowData(oHeaderData); // Set up process flow data
            }

            if (oItemsData && oItemsData.length > 0) {
                this._transformAndLoadTableData();
            }
        },

        _loadEntity: function (sPath, aFilters, sModelName) {
            const oODataModel = this.getOwnerComponent().getModel();

            return new Promise((resolve, reject) => {
                oODataModel.read(sPath, {
                    filters: aFilters,
                    success: oData => {
                        this.getView().getModel(sModelName).setProperty("/results", oData.results || []);
                        resolve();
                    },
                    error: reject
                });
            });
        },

        _setModel: function (sName, oData) {
            this.getView().setModel(new JSONModel(oData), sName);
        },

        _onRouteMatched: async function (oEvent) {
            this._setBusy(true);
            const { rfqNum } = oEvent.getParameter("arguments");
            if (!rfqNum) {
                this._showError("RFQ Number is not present!!");
                this._navigateToList();
                return;
            }

            try {
                this._initializeModels();
                await this._loadData(rfqNum);
            } catch (oError) {
                this._showError(`Failed to load data: ${oError.message}`);
            } finally {
                this._setBusy(false);
            }
        },

        /* === CHART DATA === */
        _loadChartData: function (aFilters) {
            const oODataModel = this.getOwnerComponent().getModel();
            const oChartModel = this.getView().getModel("oChartModel");

            return new Promise((resolve, reject) => {
                oODataModel.read("/SupplierStatusDistribution", {
                    filters: aFilters,
                    success: (oData) => {
                        if (oData.results && oData.results[0]) {
                            const oStatusData = oData.results[0];

                            // Transform data for chart visualization
                            const aChartData = this._transformStatusDataForChart(oStatusData);

                            // Update both chartData and supplierDetails
                            oChartModel.setProperty("/chartData", aChartData);
                            oChartModel.setProperty("/supplierDetails", oStatusData.SupplierDetails || []);
                        } else {
                            // Set empty arrays if no data
                            oChartModel.setProperty("/chartData", []);
                            oChartModel.setProperty("/supplierDetails", []);
                        }
                        resolve();
                    },
                    error: (oError) => {
                        console.error("Error loading chart data:", oError);
                        reject(oError);
                    }
                });
            });
        },

        _transformStatusDataForChart: function (oStatusData) {
            // Transform the status counts into chart-friendly format
            return [
                {
                    type: "Submitted",
                    count: oStatusData.SubmittedCount || 0,
                    color: "#4CAF50" // Green for submitted
                },
                {
                    type: "Accepted",
                    count: oStatusData.AcceptedCount || 0,
                    color: "#2196F3" // Blue for accepted
                },
                {
                    type: "Not Accepted",
                    count: oStatusData.NotAcceptedCount || 0,
                    color: "#FF9800" // Orange for not accepted
                },
                {
                    type: "Rejected",
                    count: oStatusData.RejectedCount || 0,
                    color: "#F44336" // Red for rejected
                },
                {
                    type: "Pending",
                    count: this._calculatePendingCount(oStatusData),
                    color: "#9E9E9E" // Grey for pending
                }
            ];
        },

        _calculatePendingCount: function (oStatusData) {
            // Calculate pending count based on total suppliers minus other statuses
            const totalSuppliers = oStatusData.SupplierDetails ? oStatusData.SupplierDetails.length : 0;
            const accountedSuppliers = (oStatusData.SubmittedCount || 0) +
                (oStatusData.AcceptedCount || 0) +
                (oStatusData.NotAcceptedCount || 0) +
                (oStatusData.RejectedCount || 0);

            return Math.max(0, totalSuppliers - accountedSuppliers);
        },

        /* === TABLE DATA === */
        _transformAndLoadTableData: function () {
            const oItemsModel = this.getView().getModel("oItemsModel");
            const oTableDataModel = this.getView().getModel("oTableDataModel");
            const aItems = oItemsModel.getProperty("/results") || oItemsModel.getProperty("/value");

            if (!aItems || aItems.length === 0) {
                oTableDataModel.setProperty("/quotations", []);
                return;
            }

            // 1) Unique materials (for dynamic columns)
            const aMaterials = aItems.reduce((acc, item) => {
                if (!acc.find(m => m.MaterialDesc === item.MaterialDesc)) {
                    acc.push({ MaterialDesc: item.MaterialDesc, MaterialNo: item.MaterialNo });
                }
                return acc;
            }, []);

            // 2) Group by bidder; collect prices AND scores
            const oGrouped = aItems.reduce((acc, item) => {
                const { Bidder, SupplierQuotation, QuotationValue, MaterialDesc, Netpr, Currency, TOTAL_SCORE } = item;

                if (!acc[Bidder]) {
                    acc[Bidder] = {
                        quotationNo: SupplierQuotation,
                        supplier: Bidder,              // or "Supplier " + Bidder
                        quotationValue: Number(QuotationValue) || 0,
                        currency: Currency || "INR",
                        materialPrices: {},
                        materialScores: {},
                        _scoreSum: 0,
                        _scoreCnt: 0
                    };
                }

                const sSafeKey = (MaterialDesc || "").replace(/[^a-zA-Z0-9]+/g, "_");
                acc[Bidder].materialPrices[sSafeKey] = Netpr;
                acc[Bidder].materialScores[sSafeKey] = TOTAL_SCORE;

                const sc = Number(TOTAL_SCORE);
                if (!Number.isNaN(sc)) {
                    acc[Bidder]._scoreSum += sc;
                    acc[Bidder]._scoreCnt += 1;
                }
                return acc;
            }, {});

            // 3) Finalize rows; compute aggregate TOTAL_SCORE as average across items
            const aQuotations = Object.values(oGrouped).map(q => {
                const avg = q._scoreCnt ? (q._scoreSum / q._scoreCnt) : 0;
                q.TOTAL_SCORE = avg; // keep the name you sort on
                delete q._scoreSum; delete q._scoreCnt;
                return q;
            });

            oTableDataModel.setProperty("/quotations", aQuotations);
            oTableDataModel.setProperty("/totalCount", aQuotations.length);

            const minPrice = aQuotations.reduce((min, q) => Math.min(min, Number(q.quotationValue) || Infinity), Infinity);
            const maxScore = aQuotations.reduce((max, q) => Math.max(max, Number(q.TOTAL_SCORE) || 0), 0);
            oTableDataModel.setProperty("/minQuotationValue", minPrice);
            oTableDataModel.setProperty("/maxTotalScore", maxScore);

            // remember materials + default mode
            this._aMaterials = aMaterials;
            this._rankingMode = this._rankingMode || "price";

            // 4) Build table for current mode
            this._buildTableStructure(this._aMaterials, this._rankingMode);
        },

        _buildTableStructure: function (aMaterials, sMode /* "price" | "score" */) {
            const oTable = this.byId("quotationTable");
            const oModel = this.getView().getModel("oTableDataModel");

            oTable.destroyColumns();
            oTable.destroyItems();

            // Row highlight: min price OR max score
            const oTemplate = new sap.m.ColumnListItem({
                highlight: {
                    parts: [
                        { path: "oTableDataModel>quotationValue" },
                        { path: "oTableDataModel>TOTAL_SCORE" }
                    ],
                    formatter: (price, score) => {
                        if (sMode === "score") {
                            const max = Number(oModel.getProperty("/maxTotalScore")) || 0;
                            return Number(score) === max ? sap.ui.core.ValueState.Success : sap.ui.core.ValueState.None;
                        } else {
                            const min = Number(oModel.getProperty("/minQuotationValue")) || Infinity;
                            return Number(price) === min ? sap.ui.core.ValueState.Success : sap.ui.core.ValueState.None;
                        }
                    }
                }
            });

            // Static columns
            oTable.addColumn(new sap.m.Column({ header: new sap.m.Text({ text: "Quotation No" }) }));
            oTemplate.addCell(new sap.m.Text({ text: "{oTableDataModel>quotationNo}" }));

            oTable.addColumn(new sap.m.Column({ header: new sap.m.Text({ text: "Supplier" }) }));
            oTemplate.addCell(new sap.m.Text({ text: "{oTableDataModel>supplier}" }));

            // Mode-specific static column
            if (sMode === "price") {
                oTable.addColumn(new sap.m.Column({ header: new sap.m.Text({ text: "Quotation Value" }), hAlign: "End" }));
                oTemplate.addCell(new sap.m.ObjectNumber({
                    number: "{oTableDataModel>quotationValue}",
                    unit: "{oTableDataModel>currency}"
                }));
            } else { // score
                oTable.addColumn(new sap.m.Column({ header: new sap.m.Text({ text: "Total Score" }), hAlign: "End" }));
                oTemplate.addCell(new sap.m.ObjectNumber({
                    number: {
                        path: "oTableDataModel>TOTAL_SCORE",
                        formatter: v => (v == null ? "-" : v)
                    },
                    unit: "pts"
                }));
            }

            // Dynamic material columns
            aMaterials.forEach(material => {
                const full = material.MaterialDesc || "";
                const short = full.length > 15 ? full.substring(0, 15) + "..." : full;
                const key = full.replace(/[^a-zA-Z0-9]+/g, "_");

                oTable.addColumn(new sap.m.Column({
                    width: "12%",
                    hAlign: "End",
                    header: new sap.m.Text({ text: `${short} (${sMode === "score" ? "Score" : "Price"})`, tooltip: full })
                }));

                if (sMode === "score") {
                    // show per-material score
                    oTemplate.addCell(new sap.m.ObjectNumber({
                        number: {
                            path: "oTableDataModel>materialScores/" + key,
                            formatter: v => (v == null ? "-" : v)
                        },
                        unit: "pts"
                    }));
                } else {
                    // show per-material price
                    oTemplate.addCell(new sap.m.ObjectNumber({
                        number: {
                            path: "oTableDataModel>materialPrices/" + key,
                            formatter: v => (v == null ? "-" : v)
                        },
                        unit: "{oTableDataModel>currency}"
                    }));
                }
            });

            // Bind rows
            oTable.bindAggregation("items", {
                path: "oTableDataModel>/quotations",
                template: oTemplate
            });
        },

        onRankingChange: function (oEvent) {
            const key = oEvent.getSource().getSelectedKey(); // "price" | "score"
            const table = this.byId("quotationTable");
            this._rankingMode = (key === "score") ? "score" : "price";

            // Rebuild columns/cells for the mode
            this._buildTableStructure(this._aMaterials, this._rankingMode);

            // Apply sort for the mode
            const sortPath = (this._rankingMode === "score") ? "TOTAL_SCORE" : "quotationValue";
            const desc = (this._rankingMode === "score"); // score: highest first
            const binding = table.getBinding("items");
            if (binding) {
                binding.sort(new sap.ui.model.Sorter(sortPath, desc));
            }
        },

        /* === PROCESS FLOW DATA === */
        _setupProcessFlowData: function () {
            var oProcessFlowModel = this.getView().getModel("oProcessFlowModel");

            // Dummy data that represents the structure you expect from the backend.
            // Replace this with your actual data source.
            var aDummyData = [
                {
                    "questionNo": "600001",
                    "createdAt": "2024-05-15",
                    "deadlineDate": "2024-06-30",
                    "suppliers": [
                        {
                            "SupplierName": "Supplier-A",
                            "SupplierCode": "SQ1",
                            "Status": "Accepted",
                            "SupplierQuotation": "1",
                            "QuotationCreationDate": "2024-05-20"
                        },
                        {
                            "SupplierName": "Supplier-B",
                            "SupplierCode": "SQ2",
                            "Status": "Accepted",
                            "SupplierQuotation": "2",
                            "QuotationCreationDate": "2024-05-22"
                        },
                        {
                            "SupplierName": "Supplier-C",
                            "SupplierCode": "SQ3",
                            "Status": "Awarded",
                            "SupplierQuotation": "3",
                            "QuotationCreationDate": "2024-05-25"
                        }
                    ],
                    "isAwarded": true,
                    "awardedDate": "2024-06-05",
                    "purchaseOrderCreated": true,
                    "purchaseOrderNumber": 1001
                }
            ];

            var aNodes = [];
            var aLanes = [
                { "id": "lane1", "icon": "sap-icon://question-mark", "label": "Question", "position": 0 },
                { "id": "lane2", "icon": "sap-icon://supplier", "label": "Suppliers", "position": 1 },
                { "id": "lane3", "icon": "sap-icon://competitor", "label": "Awarded", "position": 2 },
                { "id": "lane4", "icon": "sap-icon://cart", "label": "Purchase Order", "position": 3 }
            ];

            aDummyData.forEach(function (oData) {
                // Lane 1: Question Node
                var aSupplierNodeIds = oData.suppliers.map(s => s.SupplierQuotation);
                aNodes.push({
                    "id": oData.questionNo,
                    "lane": "lane1",
                    "title": "Question No. " + oData.questionNo,
                    "titleAbbreviation": oData.questionNo,
                    "children": aSupplierNodeIds,
                    "isTitleClickable": false,
                    "state": "Positive",
                    "stateText": "Question Created",
                    "texts": [
                        "Created: " + oData.createdAt,
                        "Deadline: " + oData.deadlineDate
                    ]
                });

                var sAwardedQuotationId;

                // Lane 2: Supplier Nodes
                oData.suppliers.forEach(function (oSupplier) {
                    var aChildren = [];
                    var sState = "Neutral";
                    var sStateText = "Pending";

                    if (oSupplier.Status === "Awarded") {
                        sAwardedQuotationId = "awarded-" + oSupplier.SupplierQuotation;
                        aChildren.push(sAwardedQuotationId);
                        sState = "Positive";
                        sStateText = "Awarded";
                    } else if (oSupplier.Status === "Accepted") {
                        sState = "Positive";
                        sStateText = "Accepted";
                    }

                    aNodes.push({
                        "id": oSupplier.SupplierQuotation,
                        "lane": "lane2",
                        "title": oSupplier.SupplierName,
                        "titleAbbreviation": oSupplier.SupplierCode,
                        "children": aChildren,
                        "isTitleClickable": false,
                        "state": sState,
                        "stateText": sStateText,
                        "texts": [
                            "Quotation No. " + oSupplier.SupplierQuotation,
                            "Created: " + oSupplier.QuotationCreationDate
                        ]
                    });
                });

                // Lane 3: Awarded Quotation Node
                if (sAwardedQuotationId) {
                    var aChildren = [];
                    if (oData.purchaseOrderCreated) {
                        aChildren.push("po-" + oData.purchaseOrderNumber);
                    }
                    aNodes.push({
                        "id": sAwardedQuotationId,
                        "lane": "lane3",
                        "title": "Awarded Quotation " + sAwardedQuotationId.split("-")[1],
                        "titleAbbreviation": sAwardedQuotationId.split("-")[1],
                        "children": aChildren,
                        "isTitleClickable": false,
                        "state": "Positive",
                        "stateText": "Awarded",
                        "texts": [
                            "Awarded Date: " + oData.awardedDate
                        ]
                    });
                }

                // Lane 4: Purchase Order Node
                if (oData.purchaseOrderCreated) {
                    aNodes.push({
                        "id": "po-" + oData.purchaseOrderNumber,
                        "lane": "lane4",
                        "title": "Purchase Order " + oData.purchaseOrderNumber,
                        "titleAbbreviation": "PO " + oData.purchaseOrderNumber,
                        "children": null,
                        "isTitleClickable": false,
                        "state": "Positive",
                        "stateText": "Created",
                        "texts": []
                    });
                }
            });

            var oProcessFlowData = {
                "nodes": aNodes,
                "lanes": aLanes
            };

            oProcessFlowModel.setData(oProcessFlowData);
            this.getView().byId("processflow1").setZoomLevel("Two")
        },

        /* === COUNTDOWN TIMER === */
        _startCountdown: function (sDeadline) {
            if (!sDeadline) return;
            const oDeadline = new Date(sDeadline);

            if (isNaN(oDeadline)) {
                this._showError("Invalid deadline date for countdown");
                return;
            }

            if (this._countdownInterval) clearInterval(this._countdownInterval);
            this._updateCountdown(oDeadline);
            this._countdownInterval = setInterval(() => this._updateCountdown(oDeadline), this.CONFIG.COUNTDOWN_INTERVAL);
        },

        _updateCountdown: function (oDeadline) {
            const diff = Math.max(0, (oDeadline - new Date()) / 1000);
            if (diff === 0) clearInterval(this._countdownInterval);

            const secsTotal = Math.floor(diff);
            this.getView().getModel("oCountdownModel").setData({
                days: String(Math.floor(secsTotal / 86400)).padStart(2, "0"),
                hours: String(Math.floor((secsTotal % 86400) / 3600)).padStart(2, "0"),
                mins: String(Math.floor((secsTotal % 3600) / 60)).padStart(2, "0"),
                secs: String(secsTotal % 60).padStart(2, "0")
            });
        },


        onRFQAward: function () {
            var oUIState = this.getView().getModel("uiState");
            var sSelectedSupplier = oUIState.getProperty("/selectedSupplier");

            if (sSelectedSupplier) {
                MessageToast.show("Awarding to " + sSelectedSupplier);
            } else {
                MessageToast.show("Please select a supplier first");
            }
        },

        // onAfterRendering: function () {
        //     this._customizeChart();
        // },

        // _customizeChart: function () {
        //     var oVizFrame = this.getView().byId("idVizFrame");
        //     if (oVizFrame) {
        //         oVizFrame.setVizProperties({
        //             plotArea: {
        //                 colorPalette: ["#5CB85C", "#D9534F", "#F0AD4E", "#5BC0DE"]
        //             },
        //             title: { visible: false },
        //             legend: { position: "bottom" }
        //         });
        //     }
        // },

        onNodePress: function (oEvent) {
            var oNode = oEvent.getParameter("node");
            var sNodeId = oNode.getNodeId();
            MessageToast.show("Node pressed: " + sNodeId);
        },

        /* === FORMATTERS === */

        formatDate: function (date) {
            if (!date) return "";

            var oDate = new Date(date);
            return sap.ui.core.format.DateFormat.getDateInstance({
                pattern: "yyyy-MM-dd"
            }).format(oDate);
        },

        // Add this formatter for status colors
        formatStatusState: function (sStatus) {
            switch (sStatus) {
                case "Submitted": return "Success";
                case "Accepted": return "Information";
                case "Not_Accepted": return "Warning";
                case "Rejected": return "Error";
                case "Pending": return "None";
                default: return "None";
            }
        },

        _formatPrice: function (value) {
            if (!value) return "";
            return parseFloat(value).toFixed(2);
        },

        /* === HELPER FUNCTIONS === */
        _setBusy: function (bBusy) {
            this.getView().setBusy(bBusy);
        },

        _showError: function (sMessage = "Something went wrong, Please Try Again After Sometime", oOptions = {}) {
            const { title = "Error", actions = [MessageBox.Action.OK], onClose } = oOptions;
            MessageBox.error(sMessage, { title, actions, onClose });
        },

        handleLinkPress: function () {
            this.oRouter.navTo("RouteRFQPriceList");
        },

        _navigateToList: function () {
            this.oRouter.navTo("RouteRFQPriceList");
        },

    });
});