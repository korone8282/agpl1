import { createSlice } from "@reduxjs/toolkit";

const storedData = localStorage.getItem("data") ? JSON.parse(localStorage.getItem("data")) : {};

const initialState = {
    date: "",
    days: 31,
    month: 1,
    section: "",
    ...storedData,
    year: Number(storedData?.year) || 2026,
};

const dataSlice = createSlice({
    name: "data",
    initialState,
    reducers: {
        setDate: (state,action) => {
        state.date = action.payload;
        localStorage.setItem("data",JSON.stringify(state));
        },
        setMonth: (state, action) => {
        state.month = action.payload;
        localStorage.setItem("data",JSON.stringify(state));
        },
        setSection: (state, action) => {
        state.section = action.payload;
        localStorage.setItem("data",JSON.stringify(state));
        },
        setDays: (state, action) => {
        state.days = action.payload;
        localStorage.setItem("data",JSON.stringify(state));
        },
        setYear: (state, action) => {
        const y = Number(action.payload);
        if (Number.isInteger(y) && y >= 2000 && y <= 2100) {
            state.year = y;
            localStorage.setItem("data", JSON.stringify(state));
        }
        },
    }
});

export const {setDate,setMonth,setSection,setDays,setYear} = dataSlice.actions;
export default dataSlice.reducer;
