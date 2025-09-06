sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/m/MessageToast",
    "sap/m/MessageBox"
], function (Controller, JSONModel, Filter, FilterOperator, MessageToast, MessageBox) {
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

            // Set up additional data models including process flow
            this._setupData();
        },

        _initializeModels: function () {
            this._setModel("oHeaderModel", { results: [] });
            this._setModel("oItemsModel", { results: [] });
            // this._setModel("oSupplierModel", { results: [] });
            this._setModel("oCountdownModel", { days: "--", hours: "--", mins: "--", secs: "--" });
            this._setModel("oProcessFlowModel", {}); // Model for process flow
        },

        /* === DATA LOADING === */
        _loadData: async function (rfqNum) {
            const oHeaderModel = this.getView().getModel("oHeaderModel");

            let aFilters = [
                new Filter("RfqNumber", FilterOperator.EQ, rfqNum),
            ];

            await Promise.all([
                this._loadEntity("/RFQHeaders", aFilters, "oHeaderModel"),
                this._loadEntity("/RFQItems", aFilters, "oItemsModel"),
            ]);

            const oHeaderData = oHeaderModel.getProperty("/results")[0]; // Assuming single header result

            if (oHeaderData) {
                this._startCountdown(oHeaderData.EventEndDate);
                this._setupProcessFlowData(oHeaderData); // Set up process flow data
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

        _showError: function (sMessage = "Something went wrong, Please Try Again After Sometime", oOptions = {}) {
            const { title = "Error", actions = [MessageBox.Action.OK], onClose } = oOptions;
            MessageBox.error(sMessage, { title, actions, onClose });
        },

        _setupData: function () {
            // Create a separate JSON model for application data
            var oChartData = {
                pieData: [
                    { type: "Accepted & Participated", count: 4 },
                    { type: "Rejected", count: 1 },
                    { type: "Not Responded Yet", count: 2 },
                    { type: "Accepted but not participated", count: 0 }
                ],
                quotations: [
                    { questionNo: "600001", supplier: "Supplier-Q1", quotationValue: "INR 1,728.00", q1: "INR 350.00", q2: "INR 248.00", q3: "INR 200.00", q4: "INR 330.00", q5: "INR 310.00", q6: "INR 310.00", isLowest: true },
                    { questionNo: "600002", supplier: "Supplier-Q2", quotationValue: "INR 2,328.00", q1: "INR 820.00", q2: "INR 312.00", q3: "INR 399.00", q4: "INR 520.00", q5: "INR 289.00", q6: "INR 289.00" },
                    { questionNo: "600003", supplier: "Supplier-Q3", quotationValue: "INR 2,530.00", q1: "INR 470.00", q2: "INR 460.00", q3: "INR 230.00", q4: "INR 470.00", q5: "INR 455.00", q6: "INR 455.00" },
                    { questionNo: "600004", supplier: "Supplier-Q4", quotationValue: "INR 2,709.00", q1: "INR 450.00", q2: "INR 481.00", q3: "INR 448.00", q4: "INR 471.00", q5: "INR 454.00", q6: "INR 454.00" },
                    { questionNo: "600006", supplier: "Supplier-Q5", quotationValue: "INR 2,700.00", q1: "INR 472.00", q2: "INR 462.00", q3: "INR 448.00", q4: "INR 472.00", q5: "INR 453.00", q6: "INR 453.00" },
                    { questionNo: "600008", supplier: "Supplier-Q6", quotationValue: "INR 2,760.00", q1: "INR 473.00", q2: "INR 463.00", q3: "INR 447.00", q4: "INR 473.00", q5: "INR 482.00", q6: "INR 482.00" },
                    { questionNo: "600009", supplier: "Supplier-Q7", quotationValue: "INR 2,798.00", q1: "INR 474.00", q2: "INR 464.00", q3: "INR 446.00", q4: "INR 474.00", q5: "INR 487.00", q6: "INR 487.00", isHighest: true }
                ],
                eventDetails: {
                    startDate: "25-07-2025, 6:30PM",
                    endDate: "25-07-2025, 7:30PM",
                    targetValue: "INR 2,500.00",
                    duration: { days: "2 Days", hours: "10 Hrs", minutes: "43 Mins", seconds: "32 Sec" }
                }
            };

            // Create and set a separate JSON model
            var oChartModel = new JSONModel(oChartData);
            this.getView().setModel(oChartModel, "oChartModel");
        },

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
            this.getView().byId("processflow1").setZoomLevel("One")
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

        handleLinkPress: function () {
            this.oRouter.navTo("RouteRFQPriceList");
        },

        _navigateToList: function () {
            this.oRouter.navTo("RouteRFQPriceList");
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

        onAfterRendering: function () {
            this._customizeChart();
        },

        _customizeChart: function () {
            var oVizFrame = this.getView().byId("idPieChart");
            if (oVizFrame) {
                oVizFrame.setVizProperties({
                    plotArea: {
                        colorPalette: ["#5CB85C", "#D9534F", "#F0AD4E", "#5BC0DE"]
                    },
                    title: { visible: false },
                    legend: { position: "bottom" }
                });
            }
        },

        _setBusy: function (bBusy) {
            this.getView().setBusy(bBusy);
        },

        onNodePress: function (oEvent) {
            var oNode = oEvent.getParameter("node");
            var sNodeId = oNode.getNodeId();
            MessageToast.show("Node pressed: " + sNodeId);
        }
    });
});